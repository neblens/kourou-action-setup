import { describe, expect, it } from "vitest";
import { normalizeVersion, readInputs } from "../src/inputs.js";

function reader(values: Record<string, string>) {
	return (name: string) => values[name] ?? "";
}

describe("normalizeVersion", () => {
	it.each([
		["latest", "latest"],
		["v0.1.0-rc.7", "v0.1.0-rc.7"],
		["0.1.0-rc.7", "v0.1.0-rc.7"],
		[" 1.2.3 ", "v1.2.3"],
	])("%s gives %s", (input, expected) => {
		expect(normalizeVersion(input)).toBe(expected);
	});

	it.each(["main", "v1", "1.2", "v1.2.3; rm -rf /"])("refuses %s", (input) => {
		expect(() => normalizeVersion(input)).toThrow(
			/is not "latest" or a version/,
		);
	});
});

describe("readInputs", () => {
	it("needs no input at all", () => {
		expect(readInputs(reader({}))).toEqual({
			version: "latest",
			cache: true,
			profile: "ci",
			start: "auto",
			install: {
				organization: "ci",
				serviceAccount: "ci",
				devicesUrl: "http://localhost:3101",
			},
		});
	});

	it("reads a kourou profile", () => {
		const inputs = readInputs(
			reader({ "kourou-url": "https://k.example", "kourou-key": "kou_abc" }),
		);
		expect(inputs.kourou).toEqual({ url: "https://k.example", key: "kou_abc" });
	});

	it.each([
		[
			{ "kourou-url": "https://k.example" },
			"kourou-url is set, so kourou-key must be set too",
		],
		[
			{ "kourou-key": "kou_abc" },
			"kourou-key is set, so kourou-url must be set too",
		],
	])("refuses half a kourou profile", (values, message) => {
		expect(() => readInputs(reader(values))).toThrow(message);
	});

	it("reads a kouadm profile", () => {
		expect(
			readInputs(reader({ "kouadm-profile": " H4sI " })).kouadmProfile,
		).toBe("H4sI");
	});

	it.each<Record<string, string>>([
		{ "kourou-url": "https://k.example", "kourou-key": "kou_abc" },
		{ "kouadm-profile": "H4sI" },
	])("refuses start: true with a profile for an existing install", (values) => {
		expect(() => readInputs(reader({ start: "true", ...values }))).toThrow(
			/leave out kourou-url/,
		);
	});

	it("refuses an unknown start mode", () => {
		expect(() => readInputs(reader({ start: "yes" }))).toThrow(
			'start must be auto, true or false, not "yes"',
		);
	});

	it("refuses a cache value that is not a boolean", () => {
		expect(() => readInputs(reader({ cache: "yes" }))).toThrow(
			"cache must be true or false",
		);
	});

	it("refuses a profile name that is not a folder name", () => {
		expect(() => readInputs(reader({ profile: "../x" }))).toThrow(
			/profile "..\/x"/,
		);
	});
});
