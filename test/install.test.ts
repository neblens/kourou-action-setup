import { describe, expect, it } from "vitest";
import { cacheKey, moduleProxy, parseModuleVersion } from "../src/install.js";

describe("parseModuleVersion", () => {
	it("reads the version the proxy and go list print", () => {
		expect(
			parseModuleVersion(
				'{"Version":"v0.1.0-rc.7","Time":"2026-12-18T09:25:51Z"}',
			),
		).toBe("v0.1.0-rc.7");
	});

	it("refuses output without a version", () => {
		expect(() => parseModuleVersion('{"Path": "x"}')).toThrow(/no version/);
	});

	it.each(["../../x", "v1.2.3/../..", "1.2.3", "latest"])(
		"refuses the version %s",
		(version) => {
			expect(() =>
				parseModuleVersion(JSON.stringify({ Version: version })),
			).toThrow(/no valid version/);
		},
	);
});

describe("moduleProxy", () => {
	it.each([
		[undefined, "https://proxy.golang.org"],
		["", "https://proxy.golang.org"],
		["https://goproxy.example/,direct", "https://goproxy.example"],
		["https://a.example|https://b.example", "https://a.example"],
		["direct", undefined],
		["off", undefined],
	])("GOPROXY=%s gives %s", (goproxy, expected) => {
		expect(moduleProxy(goproxy)).toBe(expected);
	});
});

describe("cacheKey", () => {
	it("holds platform, architecture and version", () => {
		expect(cacheKey("v0.1.0-rc.7", "linux", "x64")).toBe(
			"kourou-cli-linux-x64-v0.1.0-rc.7",
		);
	});
});
