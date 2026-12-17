import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { cpSync, mkdirSync, mkdtempSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

if (process.platform !== "darwin" || process.arch !== "arm64") {
  console.log("Skipping Apple Silicon launcher smoke on this platform");
  process.exit(0);
}

const root = dirname(dirname(fileURLToPath(import.meta.url)));
const packageArg = process.argv.indexOf("--package-root");
const packageRoot =
  packageArg < 0 ? root : resolve(process.argv[packageArg + 1]);
const publicBin = join(packageRoot, "dist", "bin", "hyperagent");
const launcher = join(packageRoot, "dist", "lib", "hyperagent-launcher.cjs");
const temp = mkdtempSync(join(tmpdir(), "hyperagent-macos-launcher-"));
const home = join(temp, "home");
const unsigned = join(temp, "unsigned-node");
const env = { ...process.env, HOME: home };
delete env.NODE_PATH;
delete env.COPILOT_CLI_PATH;

function run(command, args, options = {}) {
  const result = spawnSync(command, args, { encoding: "utf8", ...options });
  if (result.error) throw result.error;
  assert.equal(
    result.status,
    0,
    `${command} ${args.join(" ")}\n${result.stdout ?? ""}\n${result.stderr ?? ""}\n${result.signal ? `signal: ${result.signal}` : ""}`,
  );
  return result;
}

function entitled(binary) {
  const result = spawnSync(
    "/usr/bin/codesign",
    ["-d", "--entitlements", ":-", binary],
    { encoding: "utf8" },
  );
  return (
    result.status === 0 &&
    /<key>com\.apple\.security\.hypervisor<\/key>\s*<true\s*\/>/.test(
      `${result.stdout ?? ""}${result.stderr ?? ""}`,
    )
  );
}

try {
  mkdirSync(home, { recursive: true });
  cpSync(process.execPath, unsigned, { dereference: true });
  // ARM64 macOS requires even an unentitled binary to have an ad-hoc signature.
  // Replace any inherited signature without modifying the shared Node.
  run("/usr/bin/codesign", ["-f", "-s", "-", unsigned]);
  assert.equal(entitled(unsigned), false);
  assert.match(
    run(unsigned, ["-p", "process.versions.node"], { env }).stdout,
    /\d+\.\d+\.\d+/,
  );
  const publicVersion = run(publicBin, ["--version"], { env });
  assert.match(publicVersion.stdout, /\d+\.\d+\.\d+/);

  const first = run(unsigned, [launcher, "--check-sdk-runtime"], { env });
  assert.match(first.stdout, /Copilot SDK runtime ready/);
  const cache = join(home, ".hyperagent", "macos-node");
  const [key] = readdirSync(cache);
  assert.ok(key, "the launcher should create a private signed Node");
  const signed = join(cache, key, "node");
  assert.equal(entitled(signed), true);
  assert.equal(
    entitled(unsigned),
    false,
    "the shared Node must not be modified",
  );

  const second = run(unsigned, [launcher, "--check-sdk-runtime"], { env });
  assert.match(second.stdout, /Copilot SDK runtime ready/);
  assert.deepEqual(
    readdirSync(cache),
    [key],
    "the signed Node should be reused",
  );

  // Exercise the native addons from the same package, not from the checkout.
  run(
    signed,
    [
      join(root, "scripts", "test-native-runtime.js"),
      "--package-root",
      packageRoot,
    ],
    { env, stdio: "inherit" },
  );
  console.log("Apple Silicon npm launcher and native runtime smoke passed");
} finally {
  rmSync(temp, { recursive: true, force: true });
}
