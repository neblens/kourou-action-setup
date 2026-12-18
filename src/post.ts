import * as core from "@actions/core";
import { STATE_PROJECT, stopInstall } from "./compose.js";
import { errorMessage } from "./run.js";

async function post(): Promise<void> {
	const project = core.getState(STATE_PROJECT);
	if (project) await stopInstall(project);
}

// Cleanup must never fail the job: report and carry on.
post().catch((error: unknown) =>
	core.warning(`Could not stop the Kourou install: ${errorMessage(error)}`),
);
