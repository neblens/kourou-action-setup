import * as path from "node:path";
import * as core from "@actions/core";
import {
	ADMIN_URL,
	SERVICES_URL,
	startInstall,
	whyNoDocker,
} from "./compose.js";
import { type Inputs, readInputs } from "./inputs.js";
import { install, resolveVersion } from "./install.js";
import { addKourouProfile, installKouadmProfile } from "./profiles.js";
import { errorMessage, tempDir } from "./run.js";

async function shouldStart(inputs: Inputs): Promise<boolean> {
	if (inputs.start === "false" || inputs.kourou || inputs.kouadmProfile)
		return false;
	const why = await whyNoDocker();
	if (!why) return true;
	if (inputs.start === "true")
		throw new Error(`start: true needs Docker, but ${why}`);
	core.info(`Only installing the CLIs, since ${why}`);
	return false;
}

async function main(): Promise<void> {
	if (process.platform === "win32") {
		throw new Error(
			"Windows runners are not supported: use a Linux or macOS runner",
		);
	}
	const inputs = readInputs((name) => core.getInput(name));
	if (inputs.kourou) core.setSecret(inputs.kourou.key);
	if (inputs.kouadmProfile) core.setSecret(inputs.kouadmProfile);

	const start = await shouldStart(inputs);
	const temp = path.join(tempDir(), "kourou");
	const homes = {
		kourou: path.join(temp, "kourou-home"),
		kouadm: path.join(temp, "kouadm-home"),
	};

	const version = await core.group(
		`Install kourou and kouadm (${inputs.version})`,
		async () => {
			const resolved = await resolveVersion(inputs.version);
			core.setOutput("cache-hit", await install(resolved, inputs.cache));
			return resolved;
		},
	);
	core.info(`Installed kourou and kouadm ${version}`);
	core.setOutput("version", version);

	const outputs: Record<string, string> = {};
	const env: Record<string, string> = {};

	if (start) {
		const started = await startInstall(
			version,
			inputs.profile,
			inputs.install,
			path.join(temp, "install"),
			homes,
		);
		// KOUROU_API_KEY is the name the Neblens app reads. Only a started install's throwaway key
		// is exported: a key passed in stays out of later steps' environment.
		Object.assign(env, {
			KOUROU_URL: SERVICES_URL,
			KOUROU_API_KEY: started.key,
		});
		Object.assign(outputs, {
			"kourou-url": SERVICES_URL,
			"kourou-key": started.key,
			"admin-url": ADMIN_URL,
			"devices-url": inputs.install.devicesUrl,
			"organization-id": started.organizationId,
			"service-account-id": started.serviceAccountId,
			"compose-project": started.project,
		});
	} else {
		if (inputs.kourou) {
			await addKourouProfile(homes.kourou, inputs.profile, inputs.kourou);
			env.KOUROU_URL = inputs.kourou.url;
			outputs["kourou-url"] = inputs.kourou.url;
		}
		if (inputs.kouadmProfile) {
			outputs["admin-url"] = await installKouadmProfile(
				homes.kouadm,
				inputs.profile,
				inputs.kouadmProfile,
			);
		}
	}

	if (outputs["kourou-url"]) {
		env.KOUROU_HOME = homes.kourou;
		outputs["kourou-home"] = homes.kourou;
	}
	if (outputs["admin-url"]) {
		env.KOUADM_HOME = homes.kouadm;
		outputs["kouadm-home"] = homes.kouadm;
	}
	for (const [name, value] of Object.entries(env))
		core.exportVariable(name, value);
	for (const [name, value] of Object.entries(outputs))
		core.setOutput(name, value);
}

main().catch((error: unknown) => core.setFailed(errorMessage(error)));
