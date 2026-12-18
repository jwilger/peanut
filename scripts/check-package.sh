#!/usr/bin/env bash
set -euo pipefail

if [[ $# != 1 || ! -f $1 ]]; then
  echo 'Usage: scripts/check-package.sh <path to tgz>' >&2
  exit 2
fi

root=$(cd "$(dirname "$0")/.." && pwd -P)
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT

env -i PATH="$PATH" HOME="$work" PI_OFFLINE=1 \
  node "$root/scripts/check-package.mjs" "$1" "$work"
