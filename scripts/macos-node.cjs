const { spawn, spawnSync } = require("node:child_process");
const { createHash, randomUUID } = require("node:crypto");
const {
  chmodSync,
  copyFileSync,
  existsSync,
  mkdirSync,
  realpathSync,
  renameSync,
  rmSync,
  statSync,
} = require("node:fs");
const { homedir } = require("node:os");
const { dirname, join } = require("node:path");

function hasEntitlement(binary, run) {
  const result = run(
    "/usr/bin/codesign",
    ["-d", "--entitlements", ":-", binary],
    { encoding: "utf8" },
  );
  const output = `${result.stdout ?? ""}${result.stderr ?? ""}`;
  return (
    result.status === 0 &&
    /<key>com\.apple\.security\.hypervisor<\/key>\s*<true\s*\/>/.test(output)
  );
}

function ensureMacosNode({
  platform = process.platform,
  arch = process.arch,
  execPath = process.execPath,
  home = homedir(),
  version = process.versions.node,
  entitlements = join(__dirname, "macos-entitlements.plist"),
  run = spawnSync,
} = {}) {
  if (platform !== "darwin" || arch !== "arm64") return null;

  const source = realpathSync(execPath);
  if (hasEntitlement(source, run)) return null;

  const stat = statSync(source);
  const key = createHash("sha256")
    .update(`${source}\0${version}\0${stat.size}\0${stat.mtimeMs}\0${stat.ino}`)
    .digest("hex")
    .slice(0, 20);
  const binary = join(home, ".hyperagent", "macos-node", key, "node");
  if (existsSync(binary) && hasEntitlement(binary, run)) return binary;

  mkdirSync(dirname(binary), { recursive: true, mode: 0o700 });
  const temp = `${binary}.${randomUUID()}`;
  try {
    copyFileSync(source, temp);
    chmodSync(temp, 0o700);
    const result = run(
      "/usr/bin/codesign",
      ["-f", "-s", "-", "--entitlements", entitlements, temp],
      { encoding: "utf8" },
    );
    if (result.error || result.status !== 0) {
      throw new Error(
        `codesign failed: ${result.error?.message ?? result.stderr ?? result.stdout ?? result.status}`,
      );
    }
    if (!hasEntitlement(temp, run))
      throw new Error("codesign did not apply the Hypervisor entitlement");
    // Publish only after signing succeeds. Concurrent launches can safely replace it.
    renameSync(temp, binary);
  } catch (error) {
    throw new Error(
      `HyperAgent could not sign a private Node copy for macOS virtualization. Install Xcode command-line tools (xcode-select --install) and retry. ${error instanceof Error ? error.message : String(error)}`,
      { cause: error },
    );
  } finally {
    rmSync(temp, { force: true });
  }
  return binary;
}

function runSignedNode(binary, args, target = process, options = {}) {
  const { spawnProcess = spawn } = options;
  const child = spawnProcess(binary, args, {
    stdio: "inherit",
    // On POSIX, move child into its own process group so terminal/group
    // signals do not hit it directly and then get forwarded a second time.
    detached: process.platform !== "win32",
  });
  const signals = [
    "SIGTERM",
    "SIGINT",
    "SIGHUP",
    ...(process.platform !== "win32" ? ["SIGWINCH", "SIGQUIT"] : []),
  ];
  const handlers = new Map();
  for (const signal of signals) {
    const handler = () => {
      if (child.pid) {
        if (process.platform === "win32") {
          child.kill(signal);
        } else {
          try {
            target.kill(-child.pid, signal);
          } catch (error) {
            if (error.code !== "ESRCH") throw error;
          }
        }
      }
    };
    handlers.set(signal, handler);
    target.on(signal, handler);
  }
  const cleanup = () => {
    for (const [signal, handler] of handlers)
      target.removeListener(signal, handler);
  };
  child.once("error", (error) => {
    cleanup();
    console.error(error.message);
    target.exit(1);
  });
  child.once("exit", (code, signal) => {
    cleanup();
    if (signal) {
      const exitCodes = {
        SIGHUP: 129,
        SIGINT: 130,
        SIGQUIT: 131,
        SIGTERM: 143,
      };
      target.kill(target.pid, signal);
      target.exit(exitCodes[signal] ?? 1);
    } else {
      target.exit(code ?? 1);
    }
  });
  return child;
}

module.exports = { ensureMacosNode, hasEntitlement, runSignedNode };
