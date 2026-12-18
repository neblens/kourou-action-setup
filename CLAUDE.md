# CLAUDE.md

This repository is a TypeScript GitHub Action (`action.yml`, `node24`) that sets up Kourou, a model and build store, in CI. It installs the `kourou` and `kouadm` CLIs, then either starts a Kourou install on the runner with Docker Compose or writes CLI profiles for an existing install from secrets.

The goal is plug and play: a bare `uses:` with no inputs must work. Every new input needs a default that does the right thing, and anything the action can work out (Go, the version, whether Docker is there, the admin URL inside a profile) it works out instead of asking.

## Layout

- `src/main.ts` is the main step and `src/post.ts` the post step, which stops a started install. `inputs.ts`, `go.ts` (finds or downloads Go), `install.ts`, `profiles.ts`, `compose.ts` and `run.ts` hold the rest.
- `start: auto` (the default) starts an install when Docker Compose is there and no `kourou-url`/`kouadm-profile` is set. A started install exports `KOUROU_URL` and `KOUROU_API_KEY`, the names the Neblens app reads.
- `dist/` is the esbuild bundle (`npm run build`). It is committed and must be rebuilt with every source change; CI fails otherwise. The `.githooks/pre-commit` hook runs `biome check --write` on staged files (refusing partially staged ones), then rebuilds and stages `dist/` when a commit touches `src/`, the package files, `esbuild.config.js` or `tsconfig.json`. `npm ci`/`npm install` set `core.hooksPath` through the `prepare` script.
- `test/` holds Vitest unit tests. `.github/workflows/ci.yml` runs them, then the action itself on Linux and macOS, in a container without Go, and starting an install. Windows is not supported: the action fails early there (and `kouadm` does not build on Windows).
- Biome formats and lints with Kourou's config (`biome.json`: Biome defaults, tabs, double quotes). `npm run format` fixes, `npm run lint` checks.
- Check a change with `npm run all` (lint, typecheck, test, build).

## Environment

- Image: `ghcr.io/neblens/devcontainers/node:26` (user `code`). `.devcontainer/post-create.sh` only runs `npm ci`.
- No Go, Kourou CLIs, Docker or kubectl. `dist/main.js` still runs here with `start: false` and fake `RUNNER_TEMP`/`RUNNER_TOOL_CACHE`/`GITHUB_*` files in the scratchpad: it downloads Go itself. Starting an install runs only in CI.

## Kourou facts the action depends on

- The repo splits into the Go modules `github.com/neblens/kourou/cli`, `/client` and `/core`. Resolve CLI versions against the `cli` module through the module proxy (`https://proxy.golang.org/github.com/neblens/kourou/cli/@latest`). There are no GitHub release binaries, so installing means `go install`, which needs Go 1.21 or later (`GOTOOLCHAIN=auto` fetches the Go the module asks for).
- The release images `ghcr.io/neblens/kourou-{api,devices,admin}` are public and tagged like the CLI (`v0.1.0-rc.7`).
- `kouadm compose init <dir> --ca <ca_dir> --with-ca --version <tag> --operator <name>` writes the project and the operator profile. The images run as uid 65532; the action writes a `compose.override.yaml` that runs `api`, `devices` and `admin` as the runner's uid:gid instead, so they read the keys kouadm wrote as 600 and the runner can delete what they write in `storage/`. Then `docker compose up -d` and `kouadm operators link <name> --project <dir>`.
- A new install has no organization: `kouadm organizations list --json` prints `null`, not `[]`.
- Ports: services API `http://localhost:3100` (the client adds `/v1`), devices `3101`, admin `https://localhost:3102`.
- `kouadm --json organizations create` prints `{"id", ...}`; `kouadm --json service-accounts create <org_id> <name>` prints `{"id", "name", ..., "key"}`, the key shown once.
- A profile is a folder under the home (`--home`, `$KOUROU_HOME`/`$KOUADM_HOME`); `_default` names the default one.
  - `kourou`: files `url` and `key`. Write with `kourou profiles add <name> <url>`, key on stdin only (refuses a terminal; checks `kou_` + 64 hex offline).
  - `kouadm`: files `url`, `client.pem`, `client.key`, `ca.pem`. There is no `profiles add`, so the action takes the folder as a base64 `tar.gz` (`kouadm-profile`), copies the files (600, folders 700), then runs `kouadm profiles use <name>`.
- The admin API accepts a client certificate only if the install's CA signed it and its fingerprint is a registered active operator. So CI can't mint its own operator for an existing install without the CA key and another operator's key; it takes an operator's profile instead.
- Neither CLI reads the URL or credentials from environment variables.
- Don't guess flags or output shapes: read the CLI source at the matching tag, such as https://github.com/neblens/kourou/tree/cli/v0.1.0-rc.7/cli (commands in `cli/kouadm/cmd` and `cli/kourou/cmd`, JSON types in `core/domain`). The `cli` module is tagged `cli/vX.Y.Z`. Docs: https://kourou.neblens.com/

## Rules

- Pin every action a workflow uses to its full commit SHA, with the version in a comment: `actions/checkout@<sha> # v7.0.1`. CI requires it.
- Link the Kourou docs as https://kourou.neblens.com/, never `next.kourou.neblens.com`.
- Don't add comments to code unless they're necessary: explain a non-obvious why, never restate what the code does. Once a change is done, go back over it and remove comments that aren't needed.
- The action must never log keys, certificates or private keys. Pass secrets on stdin or in files, never as command arguments, since `@actions/exec` logs command lines. Call `core.setSecret` where each secret enters the action; for a PEM key, mask each line (`pemSecretLines`), since the runner matches masks within a line.
- Put test data, profiles, keys and certificates under `local/` (gitignored) or, for throwaway ones, the session scratchpad.
- Never print, cat or commit the contents of real profiles, `*.key` or `*.pem` files.
- Don't run commands that write to a Kourou install (create/delete models, organizations, service accounts, operators, limits) unless the user asks; check which profile is the default first.
- When changing the devcontainer install steps, update `post-create.sh`, `README.md` and this file together.
