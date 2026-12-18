# kourou-action-setup

A GitHub Action that sets up [Kourou](https://kourou.neblens.com/) in CI, with no configuration:

```yaml
- uses: neblens/kourou-action-setup@v1
```

On a Linux runner, this starts a Kourou install with Docker Compose. It creates an organization and a service account, then hands the job:

- `KOUROU_URL` and `KOUROU_API_KEY`, for your tests;
- the `kourou` and `kouadm` CLIs, with default profiles pointing at the install.

The install is removed when the job ends. Linux and macOS runners are supported, not Windows. The action needs no `setup-go`: it uses the runner's Go if there is one, and downloads Go only when it has to build the CLIs.

## Usage

If your organization requires actions pinned to a full commit SHA, pin this one too: `neblens/kourou-action-setup@<sha> # v1`.

### Test against a Kourou install on the runner

```yaml
jobs:
  test:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v7
      - uses: neblens/kourou-action-setup@v1
      - run: kourou models create "Defect detector" --build onnxruntime:fp32
      - run: npm test # reads KOUROU_URL and KOUROU_API_KEY
```

The install runs the `postgres`, `api`, `devices` and `admin` containers, at the same release as the CLIs. It listens on:

| API      | URL                      |
| -------- | ------------------------ |
| Services | `http://localhost:3100`  |
| Devices  | `http://localhost:3101`  |
| Admin    | `https://localhost:3102` |

The post step prints the container logs in a collapsed group, then removes the containers, their volumes and their files.

### Connect to an existing install

Pass credentials and the action connects to your install instead of starting one:

```yaml
- uses: neblens/kourou-action-setup@v1
  with:
    kourou-url: https://kourou.example.com
    kourou-key: ${{ secrets.KOUROU_KEY }}
```

For `kouadm`, store an operator's profile folder as one secret and pass it as `kouadm-profile`. The URL is inside the profile:

```sh
tar -C ~/.config/kouadm -cz ci | base64 | gh secret set KOUADM_PROFILE
```

```yaml
with:
  kouadm-profile: ${{ secrets.KOUADM_PROFILE }}
```

Use a dedicated operator, so you can revoke it on its own with `kouadm operators revoke ci`. On macOS the kouadm home is `~/Library/Application Support/kouadm`, or wherever `$KOUADM_HOME` points.

### Only install the CLIs

```yaml
- uses: neblens/kourou-action-setup@v1
  with:
    start: false
```

On macOS runners, which have no Docker, this is what happens without `start: false`.

## Inputs

All inputs are optional.

| Input                      | Default                 | Description                                                                                                                                  |
| -------------------------- | ----------------------- | -------------------------------------------------------------------------------------------------------------------------------------------- |
| `version`                  | `latest`                | Kourou release for the CLIs and the containers.                                                                                              |
| `start`                    | `auto`                  | `auto` starts an install when the runner has Docker and no credentials are set. `true` fails without Docker. `false` only installs the CLIs. |
| `kourou-url`, `kourou-key` |                         | Connect `kourou` to an existing install.                                                                                                     |
| `kouadm-profile`           |                         | Connect `kouadm` to an existing install, from a base64 `tar.gz` of a profile folder.                                                         |
| `organization`             | `ci`                    | Organization of a started install, created unless it exists.                                                                                 |
| `service-account`          | `ci`                    | Service account created in a started install.                                                                                                |
| `devices-url`              | `http://localhost:3101` | Public URL devices download from, in a started install.                                                                                      |
| `profile`                  | `ci`                    | Name of the profile written for each CLI and made the default.                                                                               |
| `cache`                    | `true`                  | Cache the built CLIs, keyed on version, OS and architecture.                                                                                 |

## Outputs and environment

| Output                                  | Environment                  | Description                                                |
| --------------------------------------- | ---------------------------- | ---------------------------------------------------------- |
| `kourou-url`                            | `KOUROU_URL`                 | Services API URL.                                          |
| `kourou-key`                            | `KOUROU_API_KEY`             | Service account key of a started install, masked in logs.  |
| `kourou-home`, `kouadm-home`            | `KOUROU_HOME`, `KOUADM_HOME` | Profile folders the CLIs read.                             |
| `version`, `cache-hit`                  |                              | Exact version installed, and whether it came from a cache. |
| `admin-url`, `devices-url`              |                              | Admin and devices API URLs.                                |
| `organization-id`, `service-account-id` |                              | IDs in a started install.                                  |
| `compose-project`                       |                              | Compose project folder of a started install.               |

Keys and private keys are masked in the log, and only ever reach the CLIs on stdin or in files under `$RUNNER_TEMP`. The runner empties that folder at the end of the job. A key you pass in as `kourou-key` is not exported to later steps; only the throwaway key of a started install is.

## Development

The devcontainer (Node) runs [`.devcontainer/post-create.sh`](.devcontainer/post-create.sh) when it's created, which installs the npm dependencies. It has no Go, Kourou CLIs or Docker. Starting an install needs Docker, so that part runs only in CI.

```sh
npm run format     # Biome: format and fix lint
npm run lint
npm run typecheck
npm test
npm run build      # bundles src/ into dist/, which must be committed
```

The runner runs `dist/main.js` and `dist/post.js` as they are in the repository, so commit `dist/` with every source change. A pre-commit hook in [`.githooks/`](.githooks/pre-commit) does this for you. It formats and lints the staged files with [Biome](https://biomejs.dev/), then, when the commit touches `src/` or the build config, runs `npm run build` and stages `dist/`. `npm ci` turns the hook on through the `prepare` script. CI fails when `dist/` is out of date. Other CI jobs run the action itself: on Linux and macOS; in a container without Go; and starting an install.

`local/` is gitignored: put your own profiles, keys and test data there.

| Path                       | Purpose                                                                  |
| -------------------------- | ------------------------------------------------------------------------ |
| `action.yml`               | Inputs, outputs and entry points                                         |
| `src/`                     | Action source: inputs, Go, install, profiles, Compose install, post step |
| `test/`                    | Unit tests (Vitest)                                                      |
| `dist/`                    | Bundled action, committed                                                |
| `.github/workflows/ci.yml` | Checks, then runs the action on each OS, without Go and with `start`     |
| `.devcontainer/`           | Development container                                                    |

## License

[MIT](LICENSE.md)
