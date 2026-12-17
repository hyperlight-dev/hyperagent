import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const root = join(import.meta.dirname, "..");
const read = (file: string) => readFileSync(join(root, file), "utf8");

describe("Microsoft Copilot SDK v2 integration", () => {
  it("uses the supported package and no deprecated SDK dependency", () => {
    const pkg = JSON.parse(read("package.json"));
    expect(pkg.dependencies["@microsoft/copilot-sdk"]).toMatch(/^\^2\./);
    expect(pkg.dependencies["@github/copilot-sdk"]).toBeUndefined();
  });

  it("explicitly preserves coding-agent mode and subprocess isolation", () => {
    const index = read("src/agent/index.ts");
    expect(index).toMatch(/mode:\s*"coding-agent"/);
    expect(index).toMatch(/runtime:\s*RuntimeConnection\.forSpawnedStdio\(\)/);
  });

  it("groups main-session options under the v2 namespaces", () => {
    const index = read("src/agent/index.ts");
    for (const option of [
      /skills:\s*\{\s*directories:/,
      /tools:\s*\{\s*definitions:/,
      /permissions:\s*\{\s*onRequest:/,
      /interaction:\s*\{\s*onUserInputRequest:/,
      /hooks:\s*\{\s*handlers:/,
      /events:\s*\{\s*streaming:/,
      /inference:\s*\{\s*reasoningEffort:/,
      /state:\s*\{\s*infiniteSessions:/,
    ]) {
      expect(index).toMatch(option);
    }
  });

  it("uses nested audit options and the v2 shell-output event", () => {
    const auditor = read("src/plugin-system/auditor.ts");
    expect(auditor).toMatch(/permissions:\s*\{\s*onRequest:/);
    expect(auditor).toMatch(/tools:\s*\{\s*availableTools:\s*\[\]/);
    expect(auditor).toMatch(/events:\s*\{\s*streaming:/);
    expect(auditor).toMatch(/inference:\s*\{\s*reasoningEffort:/);
    const events = read("src/agent/event-handler.ts");
    expect(events).toContain('case "tool.shell_output"');
    expect(events).not.toContain('case "tool.execution_partial_result"');
  });

  it("keeps intent as an event instead of allowlisting the removed tool", () => {
    const index = read("src/agent/index.ts");
    const gating = read("src/agent/tool-gating.ts");
    expect(index).not.toContain('"report_intent"');
    expect(gating).not.toContain('"report_intent"');
    expect(read("src/agent/event-handler.ts")).toContain(
      'case "assistant.intent"',
    );
  });

  it("documents the Microsoft SDK and exposed interactive tools", () => {
    expect(read("docs/HOW-IT-WORKS.md")).toContain("Microsoft Copilot SDK");
    const usage = read("docs/USAGE.md");
    expect(usage).toContain("`ask_user`");
    expect(usage).toContain("`llm_thought`");
  });

  it("cleans native resources in SDK-only early exits", () => {
    const index = read("src/agent/index.ts");
    expect(index).toMatch(/async function shutdownNativeResources\(\)/);
    expect(index).toMatch(
      /if \(cli\.checkSdkRuntime\)[\s\S]*?await shutdownNativeResources\(\);[\s\S]*?if \(cli\.listModels\)/,
    );
    expect(index).toMatch(
      /if \(cli\.listModels\)[\s\S]*?await shutdownNativeResources\(\);/,
    );
  });

  it("embeds the matching runtime by default and opts out only for npm packaging", () => {
    const build = read("scripts/build-binary.js");
    expect(build).toMatch(
      /!process\.argv\.includes\(\s*"--no-bundle-copilot-runtime",?\s*\)/,
    );
    expect(build).toContain("copilot-sdk-${copilotPlatform}-${process.arch}");
    expect(read("Dockerfile")).toContain("--bundle-copilot-runtime");
    expect(read(".github/workflows/publish.yml")).toContain(
      "--no-bundle-copilot-runtime",
    );
    expect(read(".github/workflows/pr-validate.yml")).toContain(
      "node scripts/test-copilot-runtime.js",
    );
    expect(read("scripts/test-copilot-runtime.js")).toContain(
      "--check-sdk-runtime",
    );
  });
});
