import { spawnSync } from "node:child_process";
import { cpSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const root = join(import.meta.dirname, "..");
const temp = mkdtempSync(join(tmpdir(), "hyperagent-sdk-smoke-"));

try {
  // Copy outside the checkout so the SDK cannot resolve node_modules from the repo.
  cpSync(join(root, "dist"), join(temp, "dist"), {
    recursive: true,
    dereference: true,
  });
  const env = { ...process.env };
  delete env.NODE_PATH;
  delete env.COPILOT_CLI_PATH;
  const result = spawnSync(
    process.execPath,
    [
      join(temp, "dist", "lib", "hyperagent-launcher.cjs"),
      "--check-sdk-runtime",
    ],
    { cwd: temp, env, stdio: "inherit" },
  );
  if (result.error) throw result.error;
  if (result.status !== 0) process.exitCode = result.status ?? 1;
} finally {
  rmSync(temp, { recursive: true, force: true });
}
