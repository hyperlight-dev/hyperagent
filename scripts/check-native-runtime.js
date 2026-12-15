#!/usr/bin/env node
/**
 * Verify the NAPI addon has the custom runtime with native modules.
 *
 * Checks the embedded guest for HyperAgent's native module names.
 * The upstream default runtime also has init_native_modules, so that
 * symbol alone does not distinguish it from our custom runtime.
 *
 * Runs as postinstall hook. Fails loudly if the wrong runtime is embedded.
 */
import { readFileSync, existsSync, readdirSync } from "fs";
import { join, dirname } from "path";
import { fileURLToPath } from "url";

const __dirname = dirname(fileURLToPath(import.meta.url));
const NAPI_DIR = join(
  __dirname,
  "..",
  "node_modules",
  "@hyperlight-dev",
  "js-host-api",
);

if (!existsSync(NAPI_DIR)) {
  // First time setup — addon not built yet. just build/setup will handle it.
  process.exit(0);
}

// Find the .node binary (name varies by platform)
const nodeFile = readdirSync(NAPI_DIR).find((f) => f.endsWith(".node"));
if (!nodeFile) {
  // No .node file yet — first time setup
  process.exit(0);
}

const NAPI_PATH = join(NAPI_DIR, nodeFile);
const binary = readFileSync(NAPI_PATH);

if (
  !["ha:ziplib", "ha:image", "ha:html", "ha:markdown"].every((name) =>
    binary.includes(Buffer.from(name)),
  )
) {
  console.error("\n❌ NAPI addon does not have the custom runtime embedded.");
  console.error(
    "   The sandbox runtime was built without native module support.",
  );
  console.error("   Fix: just build\n");
  process.exit(1);
}
