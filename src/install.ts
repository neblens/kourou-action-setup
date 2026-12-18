import * as fs from "node:fs/promises";
import * as path from "node:path";
import * as cache from "@actions/cache";
import * as core from "@actions/core";
import * as tc from "@actions/tool-cache";
import { go } from "./go.js";
import { VERSION } from "./inputs.js";
import { allExist, errorMessage, http, tempDir } from "./run.js";

// Not the repo root: the repo splits into cli, client and core modules.
const CLI_MODULE = "github.com/neblens/kourou/cli";
const TOOLS = ["kourou", "kouadm"];
const TOOL_CACHE_NAME = "kourou-cli";

export function moduleProxy(goproxy = process.env.GOPROXY): string | undefined {
	const first =
		(goproxy || "https://proxy.golang.org").split(/[,|]/)[0]?.trim() ?? "";
	return /^https?:\/\//.test(first) ? first.replace(/\/+$/, "") : undefined;
}

// The proxy answers without Go, so a cache hit never needs Go on the runner.
export async function resolveVersion(version: string): Promise<string> {
	const proxy = moduleProxy();
	if (proxy) {
		const url =
			version === "latest"
				? `${proxy}/${CLI_MODULE}/@latest`
				: `${proxy}/${CLI_MODULE}/@v/${version}.info`;
		const response = await http.get(url).catch(() => undefined);
		const status = response?.message.statusCode;
		if (response && status === 200) {
			return parseModuleVersion(await response.readBody());
		}
		if (status === 404 || status === 410) {
			throw new Error(
				`Kourou has no release ${version}: see ${proxy}/${CLI_MODULE}/@v/list`,
			);
		}
		core.warning(`Could not reach ${proxy}, asking go list instead`);
	}
	return parseModuleVersion(
		await go(["list", "-m", "-json", `${CLI_MODULE}@${version}`], {
			quiet: true,
		}),
	);
}

export function parseModuleVersion(json: string): string {
	const version = (JSON.parse(json) as { Version?: unknown }).Version;
	if (typeof version !== "string" || version === "") {
		throw new Error(`no version for ${CLI_MODULE} in ${json.slice(0, 200)}`);
	}
	// It ends up in paths the action deletes, so a bad proxy answer must not reach them.
	if (!VERSION.test(version) || !version.startsWith("v")) {
		throw new Error(
			`${CLI_MODULE} has no valid version in ${json.slice(0, 200)}`,
		);
	}
	return version;
}

export function cacheKey(
	version: string,
	platform = process.platform,
	arch = process.arch,
): string {
	return `${TOOL_CACHE_NAME}-${platform}-${arch}-${version}`;
}

export async function install(
	version: string,
	useCache: boolean,
): Promise<boolean> {
	// A self-hosted runner may already hold this version in its tool cache.
	const found = tc.find(TOOL_CACHE_NAME, version);
	if (found && (await hasTools(found))) {
		core.info(`Found Kourou CLIs ${version} in the tool cache`);
		core.addPath(found);
		return true;
	}

	// The Actions cache restores to the path it saved, so this folder's name must not change between runs.
	const bin = path.join(tempDir(), `${TOOL_CACHE_NAME}-${version}`);
	const key = cacheKey(version);
	const canCache = useCache && cache.isFeatureAvailable();

	let hit = false;
	if (canCache) {
		try {
			hit =
				(await cache.restoreCache([bin], key)) !== undefined &&
				(await hasTools(bin));
		} catch (error) {
			core.warning(
				`Could not restore the Actions cache: ${errorMessage(error)}`,
			);
		}
	}
	if (hit) {
		core.info(`Restored Kourou CLIs ${version} from the Actions cache`);
	} else {
		await go(
			["install", ...TOOLS.map((tool) => `${CLI_MODULE}/${tool}@${version}`)],
			{ env: { GOBIN: bin } },
		);
		if (canCache) {
			await cache.saveCache([bin], key).catch((error) => {
				core.warning(
					`Could not save the Actions cache: ${errorMessage(error)}`,
				);
			});
		}
	}

	core.addPath(await tc.cacheDir(bin, TOOL_CACHE_NAME, version));
	await fs.rm(bin, { recursive: true, force: true });
	return hit;
}

async function hasTools(dir: string): Promise<boolean> {
	const ext = process.platform === "win32" ? ".exe" : "";
	return allExist(
		dir,
		TOOLS.map((tool) => tool + ext),
	);
}
