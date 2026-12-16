import { readFileSync } from "node:fs";
import { join } from "node:path";
import { runInNewContext } from "node:vm";
import { describe, expect, it } from "vitest";

const loader = readFileSync(
  new URL("../src/code-validator/guest/index.js", import.meta.url),
  "utf8",
);

function load(
  platform: string,
  arch: string,
  triple: string,
  musl = false,
  options: {
    missingLdd?: boolean;
    generic?: boolean;
    loader?: string;
    report?: object;
  } = {},
) {
  const bindingPath = options.generic
    ? join("/native", "hyperlight-analysis.node")
    : join("/native", `hyperlight-analysis.${triple}.node`);
  const binding = { ping: () => "native" };
  const module = { exports: {} as { ping?: () => string } };
  runInNewContext(loader, {
    __dirname: "/native",
    module,
    process: { platform, arch, report: options.report },
    require(id: string) {
      if (id === "node:fs")
        return {
          existsSync: (path: string) =>
            path === bindingPath || path === options.loader,
        };
      if (id === "node:path") return { join };
      if (id === "node:child_process")
        return {
          spawnSync: () =>
            options.missingLdd
              ? { error: new Error("ldd not found") }
              : {
                  stdout: musl ? "" : "GNU libc",
                  stderr: musl ? "musl libc" : "",
                },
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

  it("falls back to a generic binding when ldd is missing", () => {
    expect(
      load("linux", "x64", "linux-x64-gnu", false, {
        missingLdd: true,
        generic: true,
      }).ping?.(),
    ).toBe("native");
  });

  it("detects musl from its loader when ldd is missing", () => {
    expect(
      load("linux", "x64", "linux-x64-musl", false, {
        missingLdd: true,
        loader: "/lib/ld-musl-x86_64.so.1",
      }).ping?.(),
    ).toBe("native");
  });

  it("uses Node's libc report when ldd is missing", () => {
    expect(
      load("linux", "x64", "linux-x64-musl", false, {
        missingLdd: true,
        report: { getReport: () => ({ header: {} }) },
      }).ping?.(),
    ).toBe("native");
  });

  it("handles missing ldd gracefully", () => {
    const result = load("linux", "x64", "linux-x64-gnu", false, {
      missingLdd: true,
    });
    expect(result.ping?.()).toBe("native");
  });

  it("falls back to generic binding when specific binding is not found", () => {
    const result = load("linux", "x64", "linux-x64-gnu", true, {
      generic: true,
    });
    expect(result.ping?.()).toBe("native");
  });

  it("uses the provided loader path", () => {
    const loader = "/lib/ld-musl-x86_64.so.1";
    const result = load("linux", "x64", "linux-x64-musl", false, {
      missingLdd: true,
      loader,
    });
    expect(result.ping?.()).toBe("native");
  });

  it("uses Node's glibc report when ldd is missing", () => {
    const result = load("linux", "x64", "linux-x64-gnu", false, {
      missingLdd: true,
      report: {
        getReport: () => ({ header: { glibcVersionRuntime: "2.39" } }),
      },
    });
    expect(result.ping?.()).toBe("native");
  });

  it("does not fall back to glibc when the musl binding is missing", () => {
    expect(() => load("linux", "x64", "linux-x64-gnu", true)).toThrow(
      "No native binding found for linux-x64-musl",
    );
  });
});
