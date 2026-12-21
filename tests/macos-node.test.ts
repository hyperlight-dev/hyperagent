import { createRequire } from "node:module";
import { spawn } from "node:child_process";
import {
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";

const require = createRequire(import.meta.url);
const { ensureMacosNode, runSignedNode } =
  require("../scripts/macos-node.cjs") as {
    ensureMacosNode: (options: {
      platform?: string;
      arch?: string;
      execPath: string;
      home: string;
      entitlements: string;
      version?: string;
      run: (
        command: string,
        args: string[],
        options: object,
      ) => {
        status: number;
        stdout?: string;
        stderr?: string;
        error?: Error;
      };
    }) => string | null;
    runSignedNode: (
      binary: string,
      args: string[],
      target?: {
        on(event: string, handler: () => void): void;
        removeListener(event: string, handler: () => void): void;
        exit(code: number): void;
        kill(pid: number, signal: NodeJS.Signals): void;
        pid: number;
      },
      options?: {
        spawnProcess?: (
          binary: string,
          args: string[],
          options: { stdio: "inherit"; detached: boolean },
        ) => {
          pid?: number;
          kill(signal: NodeJS.Signals): void;
          once(event: "error", handler: (error: Error) => void): void;
          once(
            event: "exit",
            handler: (
              code: number | null,
              signal: NodeJS.Signals | null,
            ) => void,
          ): void;
        };
      },
    ) => unknown;
  };

const tempDirs: string[] = [];
function fixture() {
  const dir = realpathSync(
    mkdtempSync(join(tmpdir(), "hyperagent-macos-node-")),
  );
  tempDirs.push(dir);
  const execPath = join(dir, "original-node");
  const entitlements = join(dir, "entitlements.plist");
  writeFileSync(execPath, "original Node", { mode: 0o755 });
  writeFileSync(entitlements, "entitlements");
  return { dir, execPath, entitlements };
}
const xml = "<key>com.apple.security.hypervisor</key>\n<true/>";

afterEach(() => {
  for (const dir of tempDirs.splice(0))
    rmSync(dir, { recursive: true, force: true });
});

describe("macOS Node signing", () => {
  it("ships signing assets and tests the published package on Apple Silicon", () => {
    const build = readFileSync(
      join(import.meta.dirname, "..", "scripts", "build-binary.js"),
      "utf8",
    );
    expect(build).toContain('"macos-node.cjs", "macos-entitlements.plist"');
    expect(build).toContain("const signedNode = ensureMacosNode();");
    expect(build).toContain("runSignedNode(signedNode");
    expect(build).toContain("getCliEarlyExit(args)");
    expect(build).toContain('"cli-parser.cjs"');
    const publish = readFileSync(
      join(import.meta.dirname, "..", ".github", "workflows", "publish.yml"),
      "utf8",
    );
    expect(publish).toContain("smoke-test-macos:");
    expect(publish).toContain(
      "node scripts/test-macos-launcher.js --package-root",
    );
    expect(publish).toContain('"$PACKAGE/dist/bin/hyperagent" --version');
    expect(publish).toContain('shasum -a 1 "$TMP"');
    expect(publish).toContain('if [ "$FOUND" = "$EXPECTED" ]; then');
    expect(publish).toContain("runs-on: ubuntu-latest\n    steps:");
    expect(publish).toContain("name: Build and push Docker image");
    const smoke = readFileSync(
      join(import.meta.dirname, "..", "scripts", "test-macos-launcher.js"),
      "utf8",
    );
    expect(smoke).toContain(
      'join(packageRoot, "dist", "lib", "hyperagent-launcher.cjs")',
    );
    expect(smoke).toContain('run(publicBin, ["--version"], { env })');
    expect(smoke).toContain(
      'run(unsigned, [launcher, "--check-sdk-runtime"], { env })',
    );
    expect(smoke).toContain(
      'run("/usr/bin/codesign", ["-f", "-s", "-", unsigned])',
    );
  });

  it("spawns signed child detached on POSIX", () => {
    let capturedOptions: { stdio: "inherit"; detached: boolean } | null = null;
    const child = {
      pid: 123,
      kill: () => undefined,
      once: () => undefined,
    };
    runSignedNode(
      process.execPath,
      ["-v"],
      {
        on: () => undefined,
        removeListener: () => undefined,
        exit: () => undefined,
        kill: () => undefined,
        pid: 999,
      },
      {
        spawnProcess: (_binary, _args, options) => {
          capturedOptions = options;
          return child;
        },
      },
    );
    expect(capturedOptions).toEqual({
      stdio: "inherit",
      detached: process.platform !== "win32",
    });
  });

  it.skipIf(process.platform === "win32")(
    "forwards SIGTERM to the signed child and propagates its exit",
    async () => {
      const helper = join(
        import.meta.dirname,
        "..",
        "scripts",
        "macos-node.cjs",
      );
      const childCode = `process.on("SIGTERM", () => { console.log("forwarded"); process.exit(42); }); console.log("ready:" + process.pid); setInterval(() => {}, 1000);`;
      const parentCode = `const { runSignedNode } = require(${JSON.stringify(helper)}); runSignedNode(process.execPath, ["-e", ${JSON.stringify(childCode)}]);`;
      const parent = spawn(process.execPath, ["-e", parentCode], {
        stdio: ["ignore", "pipe", "pipe"],
      });
      let stdout = "";
      let stderr = "";
      parent.stdout!.on("data", (data) => {
        stdout += data;
      });
      parent.stderr!.on("data", (data) => {
        stderr += data;
      });
      const exited = new Promise<{
        code: number | null;
        signal: NodeJS.Signals | null;
      }>((resolve, reject) => {
        parent.once("error", reject);
        parent.once("exit", (code, signal) => resolve({ code, signal }));
      });
      try {
        await new Promise<void>((resolve, reject) => {
          const timeout = setTimeout(
            () => reject(new Error(`child did not become ready: ${stderr}`)),
            5000,
          );
          parent.stdout!.on("data", () => {
            if (stdout.includes("ready:")) {
              clearTimeout(timeout);
              resolve();
            }
          });
          parent.once("exit", () => {
            clearTimeout(timeout);
            reject(new Error(`parent exited early: ${stderr}`));
          });
        });
        expect(parent.kill("SIGTERM")).toBe(true);
        expect(await exited).toEqual({ code: 42, signal: null });
        expect(stdout).toContain("forwarded");
      } finally {
        const childPid = Number(stdout.match(/ready:(\d+)/)?.[1]);
        if (childPid) {
          try {
            process.kill(childPid, "SIGKILL");
          } catch {
            /* already exited */
          }
        }
        if (parent.exitCode === null && parent.signalCode === null)
          parent.kill("SIGKILL");
      }
    },
  );

  it("does nothing outside Apple Silicon", () => {
    const { dir, execPath, entitlements } = fixture();
    for (const [platform, arch] of [
      ["linux", "arm64"],
      ["darwin", "x64"],
    ]) {
      expect(
        ensureMacosNode({
          platform,
          arch,
          execPath,
          home: dir,
          entitlements,
          run: () => {
            throw new Error("unexpected codesign");
          },
        }),
      ).toBeNull();
    }
  });

  it("uses an already entitled Node without signing or copying", () => {
    const { dir, execPath, entitlements } = fixture();
    const calls: string[][] = [];
    expect(
      ensureMacosNode({
        platform: "darwin",
        arch: "arm64",
        execPath,
        home: dir,
        entitlements,
        run: (_command, args) => {
          calls.push(args);
          return { status: 0, stdout: xml };
        },
      }),
    ).toBeNull();
    expect(calls).toHaveLength(1);
    expect(calls[0]).toEqual(["-d", "--entitlements", ":-", execPath]);
  });

  it("signs and reuses a private copy, never changing the original", () => {
    const { dir, execPath, entitlements } = fixture();
    const signed = new Set<string>();
    const calls: string[][] = [];
    const run = (_command: string, args: string[]) => {
      calls.push(args);
      if (args[0] === "-f") {
        signed.add(args.at(-1)!);
        return { status: 0 };
      }
      return {
        status: 0,
        stdout:
          signed.has(args.at(-1)!) ||
          (args.at(-1) !== execPath && signed.size > 0)
            ? xml
            : "",
      };
    };
    const options = {
      platform: "darwin",
      arch: "arm64",
      execPath,
      home: dir,
      entitlements,
      version: "22",
      run,
    };
    const binary = ensureMacosNode(options);
    expect(binary).toBeTruthy();
    expect(binary).toContain(join(dir, ".hyperagent", "macos-node"));
    expect(readFileSync(binary!, "utf8")).toBe("original Node");
    expect(readFileSync(execPath, "utf8")).toBe("original Node");
    expect(calls.filter((args) => args[0] === "-f")).toHaveLength(1);
    expect(calls.find((args) => args[0] === "-f")).toEqual([
      "-f",
      "-s",
      "-",
      "--entitlements",
      entitlements,
      expect.any(String),
    ]);
    expect(ensureMacosNode(options)).toBe(binary);
    expect(calls.filter((args) => args[0] === "-f")).toHaveLength(1);
  });

  it("rejects unsuccessful signing and leaves no partial executable", () => {
    const { dir, execPath, entitlements } = fixture();
    const run = (_command: string, args: string[]) =>
      args[0] === "-f"
        ? { status: 1, stderr: "signing failed" }
        : { status: 1 };
    expect(() =>
      ensureMacosNode({
        platform: "darwin",
        arch: "arm64",
        execPath,
        home: dir,
        entitlements,
        run,
      }),
    ).toThrow(/Xcode command-line tools.*signing failed/);
    expect(readFileSync(execPath, "utf8")).toBe("original Node");
    expect(() =>
      ensureMacosNode({
        platform: "darwin",
        arch: "arm64",
        execPath,
        home: dir,
        entitlements,
        run: (_command, args) =>
          args[0] === "-f" ? { status: 0 } : { status: 1 },
      }),
    ).toThrow(/did not apply the Hypervisor entitlement/);
  });

  it("does not accept an explicitly disabled entitlement", () => {
    const { dir, execPath, entitlements } = fixture();
    const run = (_command: string, args: string[]) =>
      args[0] === "-f"
        ? { status: 1, stderr: "stop" }
        : {
            status: 0,
            stdout: "<key>com.apple.security.hypervisor</key><false/>",
          };
    expect(() =>
      ensureMacosNode({
        platform: "darwin",
        arch: "arm64",
        execPath,
        home: dir,
        entitlements,
        run,
      }),
    ).toThrow(/stop/);
  });
});
