#!/usr/bin/env bash
set -euo pipefail

codesign -f -s - --entitlements "$(dirname "$0")/macos-entitlements.plist" "$1"
exec "$@"
