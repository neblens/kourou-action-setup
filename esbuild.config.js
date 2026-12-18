import { build } from "esbuild";

// Bundle each entry point into one ESM file under dist/, which is committed:
// the runner runs dist/main.js and dist/post.js without installing anything.
await build({
	entryPoints: { main: "src/main.ts", post: "src/post.ts" },
	outdir: "dist",
	bundle: true,
	platform: "node",
	target: "node24",
	format: "esm",
	legalComments: "none",
	// Some @actions dependencies still call require() on Node built-ins.
	banner: {
		js: "import { createRequire } from 'node:module'; const require = createRequire(import.meta.url);",
	},
	logLevel: "info",
});
