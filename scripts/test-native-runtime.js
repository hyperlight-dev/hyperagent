import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createRequire } from "node:module";
import { join, resolve } from "node:path";

const require = createRequire(import.meta.url);
const bundled = process.argv.includes("--bundled");
const packageArg = process.argv.indexOf("--package-root");
const packageRoot =
  packageArg < 0 ? null : resolve(process.argv[packageArg + 1]);
const lib = packageRoot ? join(packageRoot, "dist", "lib") : null;
const { HostFunctionModule, SandboxBuilder } = require(
  lib
    ? join(lib, "js-host-api", "lib.cjs")
    : bundled
      ? "../dist/lib/js-host-api/lib.cjs"
      : "../deps/js-host-api/lib.js",
);
const analysisPath = require.resolve(
  lib
    ? join(lib, "node_modules", "hyperlight-analysis", "index.js")
    : bundled
      ? "../dist/lib/node_modules/hyperlight-analysis/index.js"
      : "../src/code-validator/guest/index.js",
);

// Each addon statically links Hyperlight; HVF permits only one VM per process.
// Run the analysis guest in a child so the JS host owns the parent's VM.
execFileSync(
  process.execPath,
  [
    "-e",
    `const assert = require("node:assert/strict");
     const analysis = require(process.argv[1]);
     analysis.ping("native-smoke").then((result) => {
       assert.deepEqual(JSON.parse(result), { message: "pong: native-smoke" });
     }).catch((error) => { console.error(error); process.exitCode = 1; });`,
    analysisPath,
  ],
  { stdio: "inherit" },
);
const host = new HostFunctionModule("smoke");
host.register("echo", (data) => data);
const proto = await new SandboxBuilder()
  .setScratchSize(32 * 1024 * 1024)
  .setInputTransportBufferSize(1024 * 1024)
  .setOutputTransportBufferSize(1024 * 1024)
  .setHostFunctionModules([host])
  .build();
const sandbox = await proto.loadRuntime();
sandbox.addHandler(
  "smoke",
  `
import { deflate, inflate } from "ha:ziplib";
import { echo } from "host:smoke";
export function handler() {
  const data = new Uint8Array([99, 0, 127, 128, 255, 88]).subarray(1, 5);
  return {
    bytes: Array.from(inflate(new Uint8Array(deflate(data)))),
    echoed: Array.from(echo(data)),
    encoded: Array.from(new TextEncoder().encode("ABI")),
  };
}
`,
);
const loaded = await sandbox.getLoadedSandbox();
try {
  const snapshot = await loaded.snapshot();
  const expected = {
    bytes: [0, 127, 128, 255],
    echoed: [0, 127, 128, 255],
    encoded: [65, 66, 73],
  };
  assert.deepEqual(await loaded.callHandler("smoke", {}), expected);
  await loaded.restore(snapshot);
  assert.deepEqual(await loaded.callHandler("smoke", {}), expected);
} finally {
  await loaded.dispose();
}
console.log(
  `Native runtime smoke passed on ${process.platform}-${process.arch}`,
);
