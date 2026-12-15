#!/usr/bin/env bash
# The job an offloaded derive runs (.ai/repo/offload/derive.yaml), in a worktree of its own on
# the host: the build that turns src/ into the committed dist/index.html, then the artifact rules
# CI runs on it. `majordomus offload derive` brings dist/index.html back staged when it changed.
# The unit suite and build:check stay CI's (`main-checks.yml`); this is what a disk-bound Mac
# cannot run.
set -euo pipefail
# shellcheck source=scripts/offload/host-env.sh
. "$(dirname "$0")/host-env.sh"
bash scripts/offload/tools.sh
npm ci --no-audit --no-fund
npm run build
npm run verify-dist
