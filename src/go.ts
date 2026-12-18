import * as crypto from "node:crypto";
import { createReadStream } from "node:fs";
import * as path from "node:path";
import { pipeline } from "node:stream/promises";
import * as core from "@actions/core";
import * as tc from "@actions/tool-cache";
import { http, type RunOptions, run, tempDir } from "./run.js";

// From Go 1.21, GOTOOLCHAIN=auto fetches whatever newer Go the Kourou module asks for.
const MIN_GO = ">=1.21.0";

interface GoFile {
	filename: string;
	os: string;
	arch: string;
	sha256: string;
	kind: string;
}

interface GoRelease {
	version: string;
	stable: boolean;
	files: GoFile[];
}

let ready: Promise<void> | undefined;

/** Runs go outside the caller's module and workspace, finding or downloading Go on first use. */
export async function go(
	args: string[],
	options: RunOptions = {},
): Promise<string> {
	ready ??= ensureGo();
	await ready;
	return run("go", args, {
		cwd: tempDir(),
		...options,
		env: {
			GOWORK: "off",
			GOFLAGS: "-mod=mod",
			GOTOOLCHAIN: "auto",
			...options.env,
		},
	});
}

export function parseGoVersion(out: string): string | undefined {
	const match = out.match(/\bgo(\d+)\.(\d+)(?:\.(\d+))?\b/);
	return match ? `${match[1]}.${match[2]}.${match[3] ?? "0"}` : undefined;
}

export function goPlatform(
	platform: string = process.platform,
	arch: string = process.arch,
): { os: string; arch: string } {
	const goOs = (
		{ linux: "linux", darwin: "darwin", win32: "windows" } as Record<
			string,
			string
		>
	)[platform];
	const goArch = ({ x64: "amd64", arm64: "arm64" } as Record<string, string>)[
		arch
	];
	if (!goOs || !goArch) {
		throw new Error(
			`Go has no download for ${platform}/${arch}: install Go before this action`,
		);
	}
	return { os: goOs, arch: goArch };
}

export function pickGoArchive(
	releases: GoRelease[],
	os: string,
	arch: string,
): { version: string; file: GoFile } {
	for (const release of releases) {
		if (!release.stable) continue;
		const file = release.files.find(
			(f) => f.kind === "archive" && f.os === os && f.arch === arch,
		);
		if (file) return { version: release.version.replace(/^go/, ""), file };
	}
	throw new Error(`go.dev lists no stable Go archive for ${os}/${arch}`);
}

// Go is put on this process's PATH only, so later steps keep the runner's Go.
async function ensureGo(): Promise<void> {
	const current = await run("go", ["version"], { quiet: true }).then(
		parseGoVersion,
		() => undefined,
	);
	if (current && tc.evaluateVersions([current], MIN_GO)) return;

	const dir = tc.find("go", MIN_GO) || (await downloadGo());
	process.env.PATH = `${path.join(dir, "bin")}${path.delimiter}${process.env.PATH ?? ""}`;
	core.info(`Using Go from ${dir}`);
}

async function downloadGo(): Promise<string> {
	const { result } = await http.getJson<GoRelease[]>(
		"https://go.dev/dl/?mode=json",
	);
	const { os, arch } = goPlatform();
	const { version, file } = pickGoArchive(result ?? [], os, arch);

	core.info(`Downloading Go ${version}`);
	const archive = await tc.downloadTool(`https://go.dev/dl/${file.filename}`);
	const hash = crypto.createHash("sha256");
	await pipeline(createReadStream(archive), hash);
	if (hash.digest("hex") !== file.sha256) {
		throw new Error(
			`${file.filename} does not match the checksum go.dev lists`,
		);
	}

	const extracted = file.filename.endsWith(".zip")
		? await tc.extractZip(archive)
		: await tc.extractTar(archive);
	return tc.cacheDir(path.join(extracted, "go"), "go", version);
}
