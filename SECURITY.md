# Security policy

## Reporting a vulnerability

Report vulnerabilities privately through [GitHub's private vulnerability reporting](https://github.com/neblens/kourou-action-setup/security/advisories/new). Don't open a public issue.

Include what an attacker can do, the steps to reproduce it, and the action version or commit you tested. We'll acknowledge the report, keep you updated while we fix it, and credit you in the advisory unless you'd rather not be named.

Report vulnerabilities in Kourou itself, such as the `kourou` and `kouadm` CLIs or the release images, to the [Kourou repository](https://github.com/neblens/kourou/security/advisories/new).

## Supported versions

Fixes go into the latest release, and the major version tag (such as `v1`) moves to it. Pin the action to a full commit SHA to control when you take them.

## What the action does with secrets

- It never logs `kourou-key`, `kouadm-profile` or the private key in that profile, and masks each of them, line by line for the private key.
- It passes secrets to the CLIs on stdin or in files, never as command arguments.
- It writes profiles to `RUNNER_TEMP` with permissions only the runner's user can read.
- It exports only the throwaway key of an install it started, as `KOUROU_API_KEY`. A key you pass in stays out of later steps' environment.
- It stops an install it started, and deletes its files, in the post step. The runner empties `RUNNER_TEMP`, profiles included, when the job ends.
