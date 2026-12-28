#!/usr/bin/env bash
# What an offload host has for oscilla's build (.ai/repo/offload/derive.yaml), one line per tool.
# Reads only; builds nothing. The derive prints it into its log; recorded by hand into
# .ai/repo/offload/host-tools.txt with
#   ssh <host> 'cd <worktree> && bash scripts/offload/tools.sh' > .ai/repo/offload/host-tools.txt
set -u
# shellcheck source=scripts/offload/host-env.sh
. "$(dirname "$0")/host-env.sh"
v() { # $1 name, rest: the command that prints a version
  local name=$1; shift
  local line
  line=$("$@" 2>&1 | head -1) || line="missing"
  [ -n "$line" ] || line="missing"
  printf '%-14s %s\n' "$name" "$line"
}
printf '%-14s %s\n' host "$(uname -sm)"
printf '%-14s %s\n' cores "$(getconf _NPROCESSORS_ONLN 2>/dev/null)"
printf '%-14s %s GiB free\n' disk "$(df -Pk "$HOME" | awk 'NR==2 {print int($4/1048576)}')"
v asdf asdf --version
v node node --version
v npm npm --version
v git git --version
v majordomus majordomus --version
c="$HOME/dev/oscilla"
printf '%-14s %s\n' checkout "$([ -d "$c/.git" ] && git -C "$c" remote get-url origin || echo "missing: $c")"
