export interface KourouProfileInputs {
	url: string;
	key: string;
}

export interface StartInputs {
	organization: string;
	serviceAccount: string;
	devicesUrl: string;
}

type StartMode = "auto" | "true" | "false";

export interface Inputs {
	version: string;
	cache: boolean;
	profile: string;
	start: StartMode;
	install: StartInputs;
	kourou?: KourouProfileInputs;
	/** Base64 of a gzipped tar of one kouadm profile folder. */
	kouadmProfile?: string;
}

type InputReader = (name: string) => string;

const VERSION = /^v?\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?(?:\+[0-9A-Za-z.-]+)?$/;
const NAME = /^[A-Za-z0-9][A-Za-z0-9._-]*$/;

export function readInputs(read: InputReader): Inputs {
	const version = normalizeVersion(read("version") || "latest");
	const cache = readBoolean(read, "cache", true);
	const profile = read("profile") || "ci";
	if (!NAME.test(profile)) {
		throw new Error(
			`profile "${profile}" must start with a letter or digit and hold only letters, digits, ".", "_" and "-"`,
		);
	}

	const start = read("start").trim().toLowerCase() || "auto";
	if (start !== "auto" && start !== "true" && start !== "false") {
		throw new Error(`start must be auto, true or false, not "${start}"`);
	}

	const url = read("kourou-url").trim();
	const key = read("kourou-key").trim();
	if (Boolean(url) !== Boolean(key)) {
		throw new Error(
			url
				? "kourou-url is set, so kourou-key must be set too"
				: "kourou-key is set, so kourou-url must be set too",
		);
	}
	const kouadmProfile = read("kouadm-profile").trim();

	if (start === "true" && (url || kouadmProfile)) {
		throw new Error(
			"start: true sets up profiles for the install it starts, so leave out kourou-url, kourou-key and kouadm-profile",
		);
	}

	return {
		version,
		cache,
		profile,
		start,
		install: {
			organization: read("organization") || "ci",
			serviceAccount: read("service-account") || "ci",
			devicesUrl: read("devices-url") || "http://localhost:3101",
		},
		...(url && { kourou: { url, key } }),
		...(kouadmProfile && { kouadmProfile }),
	};
}

export function normalizeVersion(version: string): string {
	const v = version.trim();
	if (v === "latest") return v;
	if (!VERSION.test(v)) {
		throw new Error(
			`version "${version}" is not "latest" or a version such as v0.1.0`,
		);
	}
	return v.startsWith("v") ? v : `v${v}`;
}

function readBoolean(
	read: InputReader,
	name: string,
	fallback: boolean,
): boolean {
	const value = read(name).trim().toLowerCase();
	if (value === "") return fallback;
	if (value === "true") return true;
	if (value === "false") return false;
	throw new Error(`${name} must be true or false, not "${value}"`);
}
