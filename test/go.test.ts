import { describe, expect, it } from "vitest";
import { goPlatform, parseGoVersion, pickGoArchive } from "../src/go.js";

describe("parseGoVersion", () => {
	it.each([
		["go version go1.27.5 linux/arm64", "1.27.5"],
		["go version go1.21 darwin/amd64", "1.21.0"],
		["go version devel +abc", undefined],
	])("%s gives %s", (out, expected) => {
		expect(parseGoVersion(out)).toBe(expected);
	});
});

describe("goPlatform", () => {
	it("maps Node names to Go names", () => {
		expect(goPlatform("win32", "x64")).toEqual({
			os: "windows",
			arch: "amd64",
		});
		expect(goPlatform("darwin", "arm64")).toEqual({
			os: "darwin",
			arch: "arm64",
		});
	});

	it("refuses a platform Go has no download for", () => {
		expect(() => goPlatform("aix", "ppc64")).toThrow(
			/no download for aix\/ppc64/,
		);
	});
});

describe("pickGoArchive", () => {
	const file = (os: string, arch: string, kind = "archive") => ({
		filename: `go-${os}-${arch}-${kind}`,
		os,
		arch,
		kind,
		sha256: "00",
	});

	it("picks the archive of the newest stable release", () => {
		const releases = [
			{ version: "go1.28rc1", stable: false, files: [file("linux", "amd64")] },
			{
				version: "go1.27.5",
				stable: true,
				files: [
					file("linux", "amd64", "installer"),
					file("linux", "amd64"),
					file("linux", "arm64"),
				],
			},
		];
		expect(pickGoArchive(releases, "linux", "amd64")).toEqual({
			version: "1.27.5",
			file: file("linux", "amd64"),
		});
	});

	it("fails when no stable release has the platform", () => {
		expect(() =>
			pickGoArchive(
				[{ version: "go1.27.5", stable: true, files: [] }],
				"linux",
				"amd64",
			),
		).toThrow(/no stable Go archive for linux\/amd64/);
	});
});
