import { describe, expect, it } from "vitest";
import { overrideFile } from "../src/compose.js";

describe("overrideFile", () => {
	it("runs each Kourou service as the given user", () => {
		expect(overrideFile(1001, 118)).toBe(
			'services:\n  api:\n    user: "1001:118"\n  devices:\n    user: "1001:118"\n  admin:\n    user: "1001:118"\n',
		);
	});
});
