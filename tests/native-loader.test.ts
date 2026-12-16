import { readFileSync } from "node:fs";
import { join } from "node:path";
import { runInNewContext } from "node:vm";
import { describe, expect, it } from "vitest";

const loader = readFileSync(
  new URL("../src/code-validator/guest/index.js", import.meta.url),
  "utf8",
);

function load(platform: string, arch: string, triple: string, musl = false) {
  const bindingPath = join("/native", `hyperlight-analysis.${triple}.node`);
  const binding = { ping: () => "native" };
  const module = { exports: {} as { ping?: () => string } };
  runInNewContext(loader, {
    __dirname: "/native",
    module,
    process: { platform, arch },
    require(id: string) {
      if (id === "node:fs")
        return { existsSync: (path: string) => path === bindingPath };
      if (id === "node:path") return { join };
      if (id === "node:child_process")
        return {
          spawnSync: () => ({
            stdout: musl ? "" : "GNU libc",
            stderr: musl ? "musl libc" : "",
          }),
        };
      if (id === bindingPath) return binding;
      throw new Error(`Unexpected native binding: ${id}`);
    },
  });
  return module.exports;
}

describe("native analysis loader", () => {
  it.each([
    ["linux", "x64", "linux-x64-gnu", false],
    ["linux", "x64", "linux-x64-musl", true],
    ["linux", "arm64", "linux-arm64-gnu", false],
    ["darwin", "arm64", "darwin-arm64", false],
    ["win32", "arm64", "win32-arm64-msvc", false],
  ] as const)(
    "loads the %s-%s binding (%s)",
    (platform, arch, triple, musl) => {
      expect(load(platform, arch, triple, musl).ping?.()).toBe("native");
    },
  );

  it("does not fall back to glibc when the musl binding is missing", () => {
    expect(() => load("linux", "x64", "linux-x64-gnu", true)).toThrow(
      "No native binding found for linux-x64-musl",
    );
  });
});
