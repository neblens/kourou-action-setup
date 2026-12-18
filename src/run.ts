import * as fs from "node:fs/promises";
import * as os from "node:os";
import * as path from "node:path";
import * as exec from "@actions/exec";
import { HttpClient } from "@actions/http-client";

export interface RunOptions {
	input?: string;
	cwd?: string;
	env?: Record<string, string>;
	/** For commands that print secrets to stdout. */
	quiet?: boolean;
}

// Unlike fetch, it honours the runner's HTTPS_PROXY and NO_PROXY.
export const http = new HttpClient("kourou-action-setup");

export function tempDir(): string {
	return process.env.RUNNER_TEMP || os.tmpdir();
}

// exec logs the command line, so secrets go in stdin or files, never in arguments.
export async function run(
	command: string,
	args: string[],
	options: RunOptions = {},
): Promise<string> {
	const env = options.env
		? { ...(process.env as Record<string, string>), ...options.env }
		: undefined;
	const result = await exec.getExecOutput(command, args, {
		ignoreReturnCode: true,
		silent: options.quiet ?? false,
		...(options.input !== undefined && { input: Buffer.from(options.input) }),
		...(options.cwd && { cwd: options.cwd }),
		...(env && { env }),
	});
	if (result.exitCode !== 0) {
		const detail =
			result.stderr.trim() || (options.quiet ? "" : result.stdout.trim());
		throw new Error(
			`${command} ${args.join(" ")} failed with exit code ${result.exitCode}${detail ? `: ${detail}` : ""}`,
		);
	}
	return result.stdout;
}

/** Calls fn until it resolves, or rethrows its last error once the deadline (epoch ms) has passed. */
export async function retry<T>(
	what: string,
	fn: () => Promise<T>,
	deadline: number,
	intervalMs = 2000,
): Promise<T> {
	for (;;) {
		try {
			return await fn();
		} catch (error) {
			if (Date.now() + intervalMs > deadline) {
				throw new Error(
					`${what} did not succeed in time: ${errorMessage(error)}`,
				);
			}
			await new Promise((resolve) => setTimeout(resolve, intervalMs));
		}
	}
}

export function allExist(
	dir: string,
	files: readonly string[],
): Promise<boolean> {
	return Promise.all(files.map((file) => fs.access(path.join(dir, file)))).then(
		() => true,
		() => false,
	);
}

export function errorMessage(error: unknown): string {
	return error instanceof Error ? error.message : String(error);
}
