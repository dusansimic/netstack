#!/usr/bin/env bash
# Run Playwright e2e inside the official Playwright image matching the installed
# @playwright/test version. Needed on hosts that Playwright does not support
# (e.g. Fedora: WebKit lacks system libs). Extra args go to `playwright test`.
set -euo pipefail

root="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
version="$(node -p "require('$root/apps/web/node_modules/@playwright/test/package.json').version")"
image="mcr.microsoft.com/playwright:v${version}-noble"
engine="${CONTAINER_ENGINE:-$(command -v podman || command -v docker)}"
port="${NETSTACK_WEB_PORT:?NETSTACK_WEB_PORT is not set}"

userns=()
if [[ "$(basename "$engine")" == podman* ]]; then
  userns=(--userns=keep-id)
fi

exec "$engine" run --rm --init --ipc=host --network host "${userns[@]}" \
  -v "$root:$root:Z" -w "$root/apps/web" \
  -e HOME=/tmp -e NETSTACK_WEB_PORT="$port" -e CI="${CI:-}" \
  "$image" ./node_modules/.bin/playwright test "$@"
