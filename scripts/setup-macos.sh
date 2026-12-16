#!/usr/bin/env bash
set -euo pipefail

root="$(cd "$(dirname "$0")/.." && pwd)"
bin="$root/deps/macos-bin"
mkdir -p "$bin"

# Sign a private Node copy: the runner's shared tool cache belongs to other jobs.
node="$(command -v node)"
if [ "$node" != "$bin/node" ]; then
    cp "$node" "$bin/node"
fi
codesign -f -s - --entitlements "$root/scripts/macos-entitlements.plist" "$bin/node"
codesign -d --entitlements - "$bin/node"

llvm_bin="$(rustup run 1.90 rustc --print sysroot)/lib/rustlib/$(rustup run 1.90 rustc -vV | sed -n 's/^host: //p')/bin"
if [ ! -x "$llvm_bin/llvm-ar" ]; then
    echo "Missing llvm-ar. Run just ensure-tools first." >&2
    exit 1
fi
ln -sfn "$llvm_bin/llvm-ar" "$bin/llvm-ar"

if [ -n "${GITHUB_PATH:-}" ]; then
    echo "$bin" >> "$GITHUB_PATH"
fi
printf 'For this shell: export PATH="%s:$PATH"\n' "$bin"
