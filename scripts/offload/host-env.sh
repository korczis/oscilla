# shellcheck shell=bash
# Sourced first by every script an offloaded derive runs (.ai/repo/offload/derive.yaml).
# `majordomus offload` starts the script over a non-interactive ssh shell, which reads no shell
# profile, so this sets up what the profile would: the asdf shims and ~/.local/bin.
#
# CI builds with Node 22 (.github/workflows/*.yml, `node-version: 22`), and oscilla pins no
# .tool-versions, so the newest Node 22 asdf has installed on the host is chosen; without one the
# host's default Node is used and tools.sh says which.
export ASDF_DATA_DIR="${ASDF_DATA_DIR:-$HOME/.asdf}"
export PATH="$ASDF_DATA_DIR/shims:$HOME/.local/bin:$PATH"
if [ -z "${ASDF_NODEJS_VERSION:-}" ]; then
  node22=$(ls -d "$ASDF_DATA_DIR"/installs/nodejs/22.* 2>/dev/null | sort -V | tail -1)
  [ -n "$node22" ] && export ASDF_NODEJS_VERSION="${node22##*/}"
  unset node22
fi
