import * as fs from "node:fs/promises";
import * as path from "node:path";
import * as core from "@actions/core";
import type { StartInputs } from "./inputs.js";
import { addKourouProfile, useKouadmProfile } from "./profiles.js";
import { allExist, type RunOptions, retry, run } from "./run.js";

const READY_TIMEOUT_MS = 180_000;
const KOUROU_SERVICES = ["api", "devices", "admin"];

export const SERVICES_URL = "http://localhost:3100";
export const ADMIN_URL = "https://localhost:3102";
export const STATE_PROJECT = "compose-project";
// The name the generated Compose file uses. Set it everywhere, including for kouadm, so a
// COMPOSE_PROJECT_NAME the workflow sets never points down --volumes at its own project.
const PROJECT_NAME = "kourou";

interface Homes {
	kourou: string;
	kouadm: string;
}

/** Why this runner cannot start an install, or undefined when it can. */
export async function whyNoDocker(): Promise<string | undefined> {
	if (process.platform !== "linux")
		return "GitHub only offers Docker on Linux runners";
	// In a job container, the socket reaches the host's daemon, which can neither see this
	// container's files to bind-mount them nor publish ports on its localhost.
	if (await allExist("/", [".dockerenv"])) return "the job runs in a container";
	const works = (args: string[]) =>
		run("docker", args, { quiet: true }).then(
			() => true,
			() => false,
		);
	if (!(await works(["compose", "version"])))
		return "docker compose is not installed";
	if (!(await works(["info"]))) return "the Docker daemon is not reachable";
	return undefined;
}

function compose(project: string, ...args: string[]): Promise<string> {
	return run("docker", [
		"compose",
		"--project-directory",
		project,
		"--project-name",
		PROJECT_NAME,
		...args,
	]);
}

// The images run as uid 65532. Running them as the runner's user instead lets them read the
// keys kouadm wrote as 600, and lets the runner delete what they write to storage/.
export function overrideFile(uid: number, gid: number): string {
	const services = KOUROU_SERVICES.map(
		(service) => `  ${service}:\n    user: "${uid}:${gid}"\n`,
	).join("");
	return `services:\n${services}`;
}

export async function startInstall(
	version: string,
	profile: string,
	start: StartInputs,
	root: string,
	homes: Homes,
): Promise<{
	organizationId: string;
	serviceAccountId: string;
	key: string;
	project: string;
}> {
	const project = path.join(root, "project");
	process.env.COMPOSE_PROJECT_NAME = PROJECT_NAME;
	const kouadm = (args: string[], options?: RunOptions) =>
		run("kouadm", ["--home", homes.kouadm, ...args], options);

	await fs.rm(root, { recursive: true, force: true });
	await fs.mkdir(root, { recursive: true, mode: 0o700 });

	await core.group("Write the Compose project", async () => {
		await kouadm([
			"compose",
			"init",
			project,
			"--ca",
			path.join(root, "ca"),
			"--with-ca",
			"--version",
			version,
			"--operator",
			profile,
			"--devices-url",
			start.devicesUrl,
		]);
		await useKouadmProfile(homes.kouadm, profile);
		const override = overrideFile(
			process.getuid?.() ?? 0,
			process.getgid?.() ?? 0,
		);
		await fs.writeFile(path.join(project, "compose.override.yaml"), override);
	});

	core.saveState(STATE_PROJECT, project);

	await core.group("Start the containers", async () => {
		await compose(project, "pull", "--quiet");
		await compose(project, "up", "--detach");
	});

	return core.group("Bootstrap the install", async () => {
		const deadline = Date.now() + READY_TIMEOUT_MS;
		// up returned only after migrate completed, so the database is ready: a retry could
		// register the operator twice.
		await kouadm(["operators", "link", profile, "--project", project]);
		const organizations = await retry(
			"the admin API",
			async () =>
				parseJson<{ id: string; name: string }[] | null>(
					await kouadm(["--json", "organizations", "list"]),
				) ?? [],
			deadline,
		);
		const org =
			organizations.find((o) => o.name === start.organization) ??
			parseJson<{ id: string }>(
				await kouadm(["--json", "organizations", "create", start.organization]),
			);

		// stdout holds the key: keep it out of the log.
		const account = parseJson<{ id: string; key: string }>(
			await kouadm(
				["--json", "service-accounts", "create", org.id, start.serviceAccount],
				{ quiet: true },
			),
		);
		core.setSecret(account.key);
		core.info(
			`Organization ${start.organization} (${org.id}), service account ${start.serviceAccount} (${account.id})`,
		);

		await addKourouProfile(homes.kourou, profile, {
			url: SERVICES_URL,
			key: account.key,
		});
		await retry(
			"the services API",
			() => run("kourou", ["--home", homes.kourou, "storage"]),
			deadline,
		);
		return {
			organizationId: org.id,
			serviceAccountId: account.id,
			key: account.key,
			project,
		};
	});
}

export async function stopInstall(project: string): Promise<void> {
	await core.group("Kourou container logs", async () => {
		await compose(
			project,
			"logs",
			"--no-color",
			"--timestamps",
			"--tail",
			"500",
		).catch((error) => core.warning(String(error)));
	});
	await compose(
		project,
		"down",
		"--volumes",
		"--remove-orphans",
		"--timeout",
		"1",
	);
	await fs.rm(path.dirname(project), { recursive: true, force: true });
}

function parseJson<T>(out: string): T {
	try {
		return JSON.parse(out) as T;
	} catch {
		throw new Error("kouadm --json did not print JSON");
	}
}
