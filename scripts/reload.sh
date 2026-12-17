#!/usr/bin/env bash
# Re-render/link Relay assets and restart OpenCode's background service so
# updated plugin and agent files are loaded into a fresh process.
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
DRY=0

usage() {
  printf 'Usage: %s [--dry-run]\n' "$0"
}

for arg in "$@"; do
  case "$arg" in
    --dry-run) DRY=1 ;;
    -h|--help) usage; exit 0 ;;
    *) printf 'error: unknown argument: %s\n' "$arg" >&2; usage >&2; exit 1 ;;
  esac
done

if [[ $DRY -eq 1 ]]; then
  "$ROOT/scripts/install.sh" --dry-run
else
  "$ROOT/scripts/install.sh"
fi

if ! command -v opencode >/dev/null 2>&1; then
  printf 'error: opencode is not on PATH; cannot restart the background service\n' >&2
  exit 1
fi

if [[ $DRY -eq 1 ]]; then
  printf 'would: opencode service restart\n'
  exit 0
fi

opencode service restart
opencode service status || true
printf 'done. Reopen any TUI that does not reconnect to the fresh service.\n'
