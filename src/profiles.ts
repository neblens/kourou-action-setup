import * as fs from "node:fs/promises";
import * as path from "node:path";
import * as core from "@actions/core";
import * as tc from "@actions/tool-cache";
import type { KourouProfileInputs } from "./inputs.js";
import { allExist, run, tempDir } from "./run.js";

export const KOUADM_FILES = ["url", "client.pem", "client.key", "ca.pem"];

// The runner matches masks within a line, so a multi-line value registered whole is not hidden.
export function pemSecretLines(pem: string): string[] {
	return pem
		.split(/\r?\n/)
		.map((line) => line.trim())
		.filter((line) => line.length >= 8 && !line.startsWith("-----"));
}

async function makeHome(home: string): Promise<void> {
	await fs.mkdir(home, { recursive: true, mode: 0o700 });
	await fs.chmod(home, 0o700);
}

export async function addKourouProfile(
	home: string,
	name: string,
	profile: KourouProfileInputs,
): Promise<void> {
	await makeHome(home);
	await run("kourou", ["--home", home, "profiles", "add", name, profile.url], {
		input: profile.key,
	});
	await run("kourou", ["--home", home, "profiles", "use", name]);
}

// kouadm has no `profiles add`, so the profile folder itself is the secret.
export async function installKouadmProfile(
	home: string,
	name: string,
	encoded: string,
): Promise<string> {
	const archive = Buffer.from(encoded, "base64");
	if (archive.length === 0) throw new Error("kouadm-profile is not base64");

	const work = await fs.mkdtemp(path.join(tempDir(), "kouadm-profile-"));
	try {
		const file = path.join(work, "profile.tgz");
		await fs.writeFile(file, archive, { mode: 0o600 });
		const source = await profileFolder(
			await tc.extractTar(file, path.join(work, "x")),
		);
		// copyFile follows links, which would copy in a file from elsewhere on the runner.
		for (const name of KOUADM_FILES) {
			if (!(await fs.lstat(path.join(source, name))).isFile()) {
				throw new Error(`kouadm-profile: ${name} is not a regular file`);
			}
		}
		for (const line of pemSecretLines(
			await fs.readFile(path.join(source, "client.key"), "utf8"),
		)) {
			core.setSecret(line);
		}

		const dir = path.join(home, name);
		await makeHome(home);
		await fs.mkdir(dir, { recursive: true, mode: 0o700 });
		for (const file of KOUADM_FILES) {
			const target = path.join(dir, file);
			await fs.copyFile(path.join(source, file), target);
			await fs.chmod(target, 0o600);
		}
		await useKouadmProfile(home, name);
		return (await fs.readFile(path.join(dir, "url"), "utf8")).trim();
	} finally {
		await fs.rm(work, { recursive: true, force: true });
	}
}

async function profileFolder(root: string): Promise<string> {
	if (await allExist(root, KOUADM_FILES)) return root;
	const profiles: string[] = [];
	for (const entry of await fs.readdir(root, { withFileTypes: true })) {
		const dir = path.join(root, entry.name);
		if (entry.isDirectory() && (await allExist(dir, KOUADM_FILES)))
			profiles.push(dir);
	}
	if (profiles.length === 1 && profiles[0]) return profiles[0];
	throw new Error(
		profiles.length === 0
			? `kouadm-profile holds no profile folder with ${KOUADM_FILES.join(", ")}`
			: "kouadm-profile holds several profiles: archive only the one CI uses",
	);
}

export async function useKouadmProfile(
	home: string,
	name: string,
): Promise<void> {
	await run("kouadm", ["--home", home, "profiles", "use", name]);
}
