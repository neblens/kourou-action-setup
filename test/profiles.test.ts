import { execFileSync } from "node:child_process";
import * as fs from "node:fs/promises";
import * as os from "node:os";
import * as path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const run = vi.hoisted(() => vi.fn(async () => ""));
vi.mock("../src/run.js", async (original) => ({
	...(await original<object>()),
	run,
}));
vi.mock("@actions/core", () => ({ setSecret: vi.fn() }));

const core = await import("@actions/core");
const { addKourouProfile, installKouadmProfile, KOUADM_FILES, pemSecretLines } =
	await import("../src/profiles.js");

const KEY =
	"-----BEGIN EC PRIVATE KEY-----\nMHcCAQEEIDk2YwAbCdEf\nab\n-----END EC PRIVATE KEY-----";

let home: string;
beforeEach(async () => {
	home = await fs.mkdtemp(path.join(os.tmpdir(), "kourou-test-"));
	run.mockClear();
});
afterEach(() => fs.rm(home, { recursive: true, force: true }));

describe("pemSecretLines", () => {
	it("keeps the body lines and drops the markers and short lines", () => {
		expect(pemSecretLines(KEY)).toEqual(["MHcCAQEEIDk2YwAbCdEf"]);
	});
});

describe("addKourouProfile", () => {
	it("passes the key on stdin, never as an argument", async () => {
		await addKourouProfile(path.join(home, "k"), "ci", {
			url: "https://k.example",
			key: "kou_secret",
		});
		expect(run).toHaveBeenCalledWith(
			"kourou",
			[
				"--home",
				path.join(home, "k"),
				"profiles",
				"add",
				"ci",
				"https://k.example",
			],
			{ input: "kou_secret" },
		);
		expect(run).toHaveBeenCalledWith("kourou", [
			"--home",
			path.join(home, "k"),
			"profiles",
			"use",
			"ci",
		]);
		expect(
			JSON.stringify(run.mock.calls.map((call) => (call as unknown[])[1])),
		).not.toContain("kou_secret");
	});
});

describe("installKouadmProfile", () => {
	const files = {
		url: "https://a.example\n",
		"client.pem": "CERT\n",
		"client.key": `${KEY}\n`,
		"ca.pem": "CA\n",
	};

	async function archive(
		layout: Record<string, Record<string, string>>,
	): Promise<string> {
		const src = path.join(home, "src");
		for (const [folder, content] of Object.entries(layout)) {
			await fs.mkdir(path.join(src, folder), { recursive: true });
			for (const [file, text] of Object.entries(content))
				await fs.writeFile(path.join(src, folder, file), text);
		}
		execFileSync("tar", ["-C", src, "-czf", path.join(home, "p.tgz"), "."]);
		return (await fs.readFile(path.join(home, "p.tgz"))).toString("base64");
	}

	it("installs the profile folder, private to the user, and returns its URL", async () => {
		const kouadm = path.join(home, "a");
		const url = await installKouadmProfile(
			kouadm,
			"ci",
			await archive({ admin: files }),
		);

		expect(url).toBe("https://a.example");
		const dir = path.join(kouadm, "ci");
		expect(await fs.readFile(path.join(dir, "client.key"), "utf8")).toBe(
			`${KEY}\n`,
		);
		if (process.platform !== "win32") {
			expect((await fs.stat(dir)).mode & 0o777).toBe(0o700);
			for (const file of KOUADM_FILES) {
				expect((await fs.stat(path.join(dir, file))).mode & 0o777).toBe(0o600);
			}
		}
		expect(core.setSecret).toHaveBeenCalledWith("MHcCAQEEIDk2YwAbCdEf");
		expect(run).toHaveBeenCalledWith("kouadm", [
			"--home",
			kouadm,
			"profiles",
			"use",
			"ci",
		]);
	});

	it("accepts the files at the archive root", async () => {
		const url = await installKouadmProfile(
			path.join(home, "a"),
			"ci",
			await archive({ ".": files }),
		);
		expect(url).toBe("https://a.example");
	});

	it("refuses an archive with several profiles", async () => {
		await expect(
			installKouadmProfile(
				path.join(home, "a"),
				"ci",
				await archive({ one: files, two: files }),
			),
		).rejects.toThrow(/several profiles/);
	});

	it("refuses a profile file that is a link", async () => {
		const src = path.join(home, "src");
		await fs.mkdir(path.join(src, "admin"), { recursive: true });
		for (const [file, text] of Object.entries(files))
			await fs.writeFile(path.join(src, "admin", file), text);
		await fs.writeFile(path.join(home, "elsewhere"), "SECRET\n");
		await fs.rm(path.join(src, "admin", "client.pem"));
		await fs.symlink(
			path.join(home, "elsewhere"),
			path.join(src, "admin", "client.pem"),
		);
		execFileSync("tar", ["-C", src, "-czf", path.join(home, "p.tgz"), "."]);
		const encoded = (await fs.readFile(path.join(home, "p.tgz"))).toString(
			"base64",
		);

		await expect(
			installKouadmProfile(path.join(home, "a"), "ci", encoded),
		).rejects.toThrow(/client.pem is not a regular file/);
	});

	it("refuses an archive missing a file, naming the files it needs", async () => {
		const { "ca.pem": _, ...partial } = files;
		await expect(
			installKouadmProfile(
				path.join(home, "a"),
				"ci",
				await archive({ admin: partial }),
			),
		).rejects.toThrow(
			/no profile folder with url, client.pem, client.key, ca.pem/,
		);
	});
});
