import { beforeAll, describe, expect, it } from "vitest";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../", import.meta.url));
const cases = [
  {
    command: "echo hello | tr a-z A-Z",
    stdout: "HELLO\n",
  },
  {
    command: "value=4; echo $((value * 3))",
    stdout: "12\n",
  },
  {
    command: "echo saved > /saved.txt; cat /saved.txt",
    stdout: "saved\n",
  },
  {
    command: "commands",
    stdout: expect.stringContaining("Available commands in this sandbox:"),
  },
];

const runHandler = `
import { readFileSync } from "node:fs";
import { createContext, runInContext, SourceTextModule } from "node:vm";
import { webcrypto } from "node:crypto";
import { transformSync } from "esbuild";

const source = readFileSync("src/agent/index.ts", "utf8");
// Execute the production handler generator without starting the interactive CLI.
const generator = source.slice(
  source.indexOf("const BASH_SUPPORTED_COMMANDS ="),
  source.indexOf("let bashRunnerRegistered"),
);
const { code } = transformSync(generator, { loader: "ts", target: "es2022" });
const handlerCode = runInContext(code + "\\ngetBashRunnerHandler()", createContext({
  pluginManager: { getEnabledPlugins: () => [] },
}));

// Keep encoder output and the VM's typed-array checks in the same realm.
const context = createContext({
  console, TextEncoder, TextDecoder, Uint8Array, ArrayBuffer,
  atob, btoa, queueMicrotask, crypto: webcrypto,
});
const bash = new SourceTextModule(
  readFileSync("builtin-modules/bash.js", "utf8"),
  { context },
);
await bash.link((name) => { throw new Error("Unexpected bundle import: " + name); });
await bash.evaluate();

const handler = new SourceTextModule(handlerCode, { context });
await handler.link((name) => {
  if (name === "ha:bash") return bash;
  throw new Error("Unexpected handler import: " + name);
});
await handler.evaluate();

const results = [];
for (const command of JSON.parse(process.argv[1])) {
  results.push(await handler.namespace.handler({ command }));
}
console.log(JSON.stringify(results));
`;

describe("QuickJS bash bundle", () => {
  let results: { stdout: string; stderr: string; exitCode: number }[];

  beforeAll(() => {
    execFileSync(process.execPath, ["scripts/bash-bundle/build.mjs"], {
      cwd: root,
      encoding: "utf8",
    });
    results = JSON.parse(
      execFileSync(
        process.execPath,
        [
          "--experimental-vm-modules",
          "--input-type=module",
          "-e",
          runHandler,
          JSON.stringify(cases.map(({ command }) => command)),
        ],
        { cwd: root, encoding: "utf8", timeout: 30_000 },
      ),
    );
  });

  it.each(cases)("executes $command without native timers", (testCase) => {
    const result = results[cases.indexOf(testCase)];
    expect(result).toEqual({
      stdout: testCase.stdout,
      stderr: "",
      exitCode: 0,
    });
  });
});
