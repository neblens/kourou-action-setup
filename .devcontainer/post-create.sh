#!/usr/bin/env bash

set -euo pipefail

WORKSPACE="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"

echo "==> Installing the action's npm dependencies"
npm ci --prefix "${WORKSPACE}"
