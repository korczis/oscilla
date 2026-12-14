#!/usr/bin/env bash
# Bounded, recoverable installs for the browser jobs of ci.yml.
#
#   .github/scripts/ci-install.sh browser <chromium|firefox|webkit>  # system deps, the browser
#   .github/scripts/ci-install.sh apt <package>...                    # apt-get install
#
# Why: `npx playwright install --with-deps` ran into the 15-minute job timeout three times on
# 2026-10-06, each time in apt downloading from the runner's first mirror
# (azure.archive.ubuntu.com), not in the Playwright download: WebKit's 181 packages, 126 MB,
# took 13 min 16 s (158 kB/s; run 37532638670), Firefox's 40 packages, 49.2 MB, 11 min 44 s
# (69.9 kB/s; same run, attempt 2), and a WebKit install was cancelled after 15 min (run
# 37511062059). The same steps take 20-54 s (deps and download together) on a normal run.
# The ubuntu-24.04 runner image does not ship these packages: apt reports them as newly
# installed.
#
# So each install is split into the apt part and the browser download, each bounded by a wall
# timeout and retried once. A stalled transfer is cut by apt itself after 30 s and retried
# (Acquire::*), and the retry of a timed-out apt run puts the runner's first mirror last, since a
# throttled mirror stays throttled for the minutes that matter here; archives fetched by the first
# attempt are kept and reused. Two failed attempts fail the step, so the job and `gate` fail.
#
# The runner image also lists apt sources the browsers never need (packages.microsoft.com and
# others). On 2026-12-13 packages.microsoft.com answered 403 and `apt-get update` refused it as
# "no longer signed", so `playwright install-deps webkit` failed twice in 15 s while every Ubuntu
# archive answered (train #690, run 49158918342). Every source that is not the Ubuntu archive
# is disabled before the first apt run, line by line (R073), so a third-party repository
# cannot fail an install.
set -euo pipefail

DEPS_FIRST_S=240   # over 4x the slowest normal install (54 s, apt and download together)
DEPS_RETRY_S=300   # the retry, against the next mirror
DOWNLOAD_S=120     # the Playwright download of all three browsers measured 13 s

log() { echo "ci-install: $*"; }

# Disable every apt source that names no Ubuntu archive (archive, security or ports
# .ubuntu.com, or the runner's mirror+file list), judged by line, not by file (R073): a
# one-line file (*.list and /etc/apt/sources.list) keeps its Ubuntu lines and has each foreign
# deb or deb-src line commented out; a deb822 file (*.sources) keeps its Ubuntu stanzas and
# has each foreign one set to `Enabled: no` (a stanza mixing both keeps only its Ubuntu
# URIs). A file with no Ubuntu entry is set aside whole (renamed, apt ignores it); a rewritten
# one leaves its original beside it as <name>.oscilla-disabled. The paths and the root runner
# are variables only so that tests/unit/ci-install.test.mjs can run this.
UBUNTU_APT='(archive|security|ports)\.ubuntu\.com|mirror\+file:'

# filter_one_line <file> <out>: prints "<ubuntu entries> <foreign entries>", writes the file
# with its foreign entries commented out to <out>.
filter_one_line() {
  UBUNTU_APT="$UBUNTU_APT" awk -v out="$2" '
    BEGIN { re = ENVIRON["UBUNTU_APT"] }
    /^[ \t]*deb(-src)?[ \t]/ {
      if ($0 ~ re) { kept++; print > out }
      else { foreign++; print "# oscilla-disabled (not an Ubuntu archive): " $0 > out }
      next
    }
    { print > out }
    END { print kept + 0, foreign + 0 }' "$1"
}

# filter_deb822 <file> <out>: the same for deb822 stanzas. A stanza whose URIs (continuation
# lines included) mix an Ubuntu archive with a foreign host keeps only its Ubuntu URIs and
# counts as both; an Enabled: no stanza is left as is.
filter_deb822() {
  UBUNTU_APT="$UBUNTU_APT" awk -v out="$2" '
    BEGIN { re = ENVIRON["UBUNTU_APT"]; RS = ""; ORS = "" }
    {
      n = split($0, line, "\n"); inuris = 0; off = 0; ours = ""; nu = 0; ng = 0
      for (i = 1; i <= n; i++) {
        l = tolower(line[i]); v = ""
        if (l ~ /^uris:/) { inuris = 1; v = substr(line[i], 6) }
        else if (inuris && line[i] ~ /^[ \t]/) v = line[i]
        else inuris = 0
        if (l ~ /^enabled:[ \t]*no[ \t]*$/) off = 1
        m = split(v, uri, /[ \t]+/)
        for (j = 1; j <= m; j++) {
          if (uri[j] == "") continue
          if (uri[j] ~ re) { nu++; ours = ours " " uri[j] } else ng++
        }
      }
      if (NR > 1) print "\n\n" > out
      if (off || nu + ng == 0 || ng == 0) {
        if (!off && nu > 0) kept++
        print $0 > out; next
      }
      foreign++
      if (nu > 0) {
        kept++; inuris = 0; sep = ""
        for (i = 1; i <= n; i++) {
          if (tolower(line[i]) ~ /^uris:/) { inuris = 1; print sep "URIs:" ours > out }
          else if (inuris && line[i] ~ /^[ \t]/) continue
          else { inuris = 0; print sep line[i] > out }
          sep = "\n"
        }
        next
      }
      for (i = 1; i <= n; i++) if (tolower(line[i]) !~ /^enabled:/) print line[i] "\n" > out
      print "Enabled: no" > out
    }
    END { print "\n" > out; print kept + 0, foreign + 0 }' "$1"
}

drop_foreign_sources() {
  local dir="${OSC_APT_SOURCES_DIR:-/etc/apt/sources.list.d}"
  local list="${OSC_APT_SOURCES_LIST:-/etc/apt/sources.list}" f tmp kept foreign
  local as_root="${OSC_AS_ROOT:-sudo}"
  for f in "$list" "$dir"/*.list "$dir"/*.sources; do
    [ -f "$f" ] || continue
    tmp=$(mktemp) kept='' foreign=''
    case "$f" in
      *.sources) read -r kept foreign < <(filter_deb822 "$f" "$tmp") || true ;;
      *) read -r kept foreign < <(filter_one_line "$f" "$tmp") || true ;;
    esac
    if ! [[ "$kept $foreign" =~ ^[0-9]+\ [0-9]+$ ]]; then
      log "could not read $(basename "$f"); left as it is"
    elif [ "$foreign" -eq 0 ]; then
      :
    elif [ "$kept" -eq 0 ]; then
      $as_root mv "$f" "$f.oscilla-disabled"
      log "set aside $(basename "$f"): not an Ubuntu archive, no browser needs it"
    else
      $as_root cp "$f" "$f.oscilla-disabled"
      $as_root cp "$tmp" "$f"
      log "kept the $kept Ubuntu entries of $(basename "$f"), disabled its $foreign foreign" \
        "one(s); the original is $(basename "$f").oscilla-disabled"
    fi
    rm -f "$tmp"
  done
}

configure_apt() {
  drop_foreign_sources
  sudo tee /etc/apt/apt.conf.d/80-oscilla-ci > /dev/null <<'EOF'
Acquire::Retries "3";
Acquire::http::Timeout "30";
Acquire::https::Timeout "30";
EOF
}

# Make the first entry of the runner's mirror list the last one (sources name it as
# mirror+file:/etc/apt/apt-mirrors.txt; apt tries its entries by their priority:N, so the
# entries are renumbered in the new order).
demote_first_mirror() {
  local list=/etc/apt/apt-mirrors.txt
  if [ -f "$list" ] && [ "$(grep -c . "$list")" -gt 1 ]; then
    log "mirror list before: $(tr '\n' ' ' < "$list")"
    { grep . "$list" | tail -n +2; grep . "$list" | head -n 1; } \
      | sed -E 's/[[:space:]]+priority:[0-9]+//' \
      | awk '{ printf "%s\tpriority:%d\n", $0, NR }' \
      | sudo tee "$list.new" > /dev/null
    sudo mv "$list.new" "$list"
    log "mirror list now: $(tr '\n' ' ' < "$list")"
  else
    log "no runner mirror list to reorder; retrying against the same sources"
  fi
  run_as_root 120 apt-get update -q || true
}

# run_as_root <seconds> <command...>: apt runs as root, so the timeout must too, or it cannot
# end the process it started.
run_as_root() {
  local s="$1"; shift
  sudo env "PATH=$PATH" timeout --kill-after=15s "$s" "$@"
}

# attempt_twice <label> <first-s> <retry-s> <on-retry-fn> <command...>
attempt_twice() {
  local label="$1" first="$2" retry="$3" before_retry="$4"; shift 4
  local n=1 limit="$first" start rc
  while :; do
    start=$SECONDS
    if "$@" "$limit"; then
      log "$label: done in $((SECONDS - start)) s (attempt $n)"
      return 0
    else
      rc=$?
    fi
    # (a leading newline: apt may leave its progress line open, and a workflow command must
    # start a line)
    printf '\n::warning::%s: attempt %d failed (exit %d, 124 = timed out) after %d s\n' \
      "$label" "$n" "$rc" "$((SECONDS - start))"
    if [ "$n" -ge 2 ]; then
      printf '\n::error::%s failed twice\n' "$label"
      return 1
    fi
    n=2 limit="$retry"
    # a run cut off while dpkg was unpacking leaves packages half-configured
    sudo dpkg --configure -a || true
    "$before_retry"
  done
}

deps() { run_as_root "$2" npx playwright install-deps "$1"; }
download() { timeout --kill-after=15s "$2" npx playwright install "$1"; }
apt_install() { run_as_root "$1" apt-get install -y --no-install-recommends "${APT_PACKAGES[@]}"; }
nothing() { :; }

# Sourced (by the unit test) it defines the functions and runs nothing.
[ "${BASH_SOURCE[0]}" = "$0" ] || return 0

case "${1:-}" in
  browser)
    b="${2:?browser name}"
    configure_apt
    attempt_twice "system dependencies for $b" "$DEPS_FIRST_S" "$DEPS_RETRY_S" demote_first_mirror \
      deps "$b"
    attempt_twice "$b download" "$DOWNLOAD_S" "$DOWNLOAD_S" nothing download "$b"
    ;;
  apt)
    shift
    APT_PACKAGES=("$@")
    configure_apt
    run_as_root 120 apt-get update -q
    attempt_twice "apt-get install ${APT_PACKAGES[*]}" "$DEPS_FIRST_S" "$DEPS_RETRY_S" \
      demote_first_mirror apt_install
    ;;
  *)
    echo "usage: $0 browser <chromium|firefox|webkit> | apt <package>..." >&2
    exit 2
    ;;
esac
