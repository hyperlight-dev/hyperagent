import assert from "node:assert/strict";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const bundled = process.argv.includes("--bundled");
const { HostFunctionModule, SandboxBuilder } = require(
  bundled ? "../dist/lib/js-host-api/lib.cjs" : "../deps/js-host-api/lib.js",
);
const analysis = require(
  bundled
    ? "../dist/lib/node_modules/hyperlight-analysis/index.js"
    : "../src/code-validator/guest/index.js",
);

assert.deepEqual(JSON.parse(await analysis.ping("native-smoke")), {
  message: "pong: native-smoke",
});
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
