import { defineConfig } from "vitest/config";
import { resolve } from "node:path";

const rootDir = import.meta.dirname;

export default defineConfig({
  test: {
    // Sandbox initialization can take a few seconds on first run
    testTimeout: 30_000,
    // Only run tests from this project, not from deps/
    include: ["tests/**/*.test.ts"],
    // Exclude compiled build artefacts and dependency clones
    exclude: ["dist/**", "node_modules/**", "deps/**"],
    // On Windows, two SurrogateProcessManagers each pre-create a pool of
    // surrogate processes. Keep the initial pool small — on-demand growth
    // up to the default 512 max handles spikes without wasting resources.
    env:
      process.platform === "win32"
        ? {
            HYPERLIGHT_INITIAL_SURROGATES: "4",
          }
        : {},
  },
  resolve: {
    alias: {
      // Map ha:* module imports to builtin-modules/ for standalone testing.
      // In the sandbox these are resolved by the hyperlight-js UserModuleLoader.
      "ha:doc-core": resolve(rootDir, "builtin-modules/doc-core.js"),
      "ha:ooxml-core": resolve(rootDir, "builtin-modules/ooxml-core.js"),
      "ha:pdf": resolve(rootDir, "builtin-modules/pdf.js"),
      "ha:pdf-charts": resolve(rootDir, "builtin-modules/pdf-charts.js"),
      "ha:xml-escape": resolve(rootDir, "builtin-modules/xml-escape.js"),
      "ha:str-bytes": resolve(rootDir, "builtin-modules/str-bytes.js"),
      "ha:crc32": resolve(rootDir, "builtin-modules/crc32.js"),
      "ha:base64": resolve(rootDir, "builtin-modules/base64.js"),
      // ha:ziplib is a native Rust module — use Node.js zlib shim for vitest
      "ha:ziplib": resolve(rootDir, "tests/shims/ziplib.shim.js"),
      "ha:shared-state": resolve(rootDir, "builtin-modules/shared-state.js"),
      "ha:zip-format": resolve(rootDir, "builtin-modules/zip-format.js"),
      "ha:pptx": resolve(rootDir, "builtin-modules/pptx.js"),
      "ha:pptx-charts": resolve(rootDir, "builtin-modules/pptx-charts.js"),
      "ha:pptx-tables": resolve(rootDir, "builtin-modules/pptx-tables.js"),
    },
  },
});
