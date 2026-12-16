import { describe, it, expect } from "vitest";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, join, resolve } from "node:path";

function runAutoApprove(statuses: string[]) {
  const dir = mkdtempSync(join(tmpdir(), "dependabot-retry-"));
  try {
    writeFileSync(join(dir, "statuses.json"), JSON.stringify(statuses));
    writeFileSync(join(dir, "calls"), "");
    writeFileSync(
      join(dir, "gh"),
      `#!/usr/bin/env node
const fs = require("node:fs");
const path = require("node:path");
const dir = __dirname;
const args = process.argv.slice(2);
fs.appendFileSync(path.join(dir, "calls"), JSON.stringify(args) + "\\n");
if (args[1] === "list") {
  console.log(JSON.stringify([{
    number: 505, title: "Babel update", reviews: [],
    headRepositoryOwner: { login: "hyperlight-dev" },
    headRefName: "dependabot/npm_and_yarn/babel"
  }]));
} else if (args[1] === "view") {
  const field = args[args.indexOf("--json") + 1];
  if (field === "files") console.log('{"files":[{"path":"package-lock.json"}]}');
  else if (field === "statusCheckRollup,state") console.log('{"statusCheckRollup":[{"status":"COMPLETED","conclusion":"SUCCESS","name":"CI"}],"state":"OPEN"}');
  else if (field === "commits") console.log('{"commits":[{"authors":[{"login":"dependabot[bot]"}]}]}');
  else if (field === "mergeStateStatus") {
    const file = path.join(dir, "statuses.json");
    const statuses = JSON.parse(fs.readFileSync(file, "utf8"));
    const status = statuses.length > 1 ? statuses.shift() : statuses[0];
    fs.writeFileSync(file, JSON.stringify(statuses));
    if (status === "API_ERROR") {
      console.error("GitHub API unavailable");
      process.exit(1);
    }
    console.log(status);
  } else process.exit(2);
} else if (args[1] !== "review" && args[1] !== "merge") process.exit(2);
`,
      { mode: 0o755 },
    );
    writeFileSync(
      join(dir, "sleep"),
      '#!/bin/sh\nprintf \'["sleep","%s"]\\n\' "$1" >> "$(dirname "$0")/calls"\n',
      { mode: 0o755 },
    );
    const result = spawnSync(
      "bash",
      [
        resolve("scripts/auto-approve-dependabot.sh"),
        "hyperlight-dev/hyperagent",
      ],
      {
        env: { ...process.env, PATH: `${dir}${delimiter}${process.env.PATH}` },
        encoding: "utf8",
        timeout: 10_000,
      },
    );
    if (result.error) throw result.error;
    const calls: string[][] = readFileSync(join(dir, "calls"), "utf8")
      .trim()
      .split("\n")
      .map((line) => JSON.parse(line));
    return {
      ...result,
      calls,
      queries: calls.filter((args) => args.includes("mergeStateStatus")),
      sleeps: calls.filter((args) => args[0] === "sleep"),
      merges: calls.filter((args) => args[1] === "merge"),
    };
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

describe.skipIf(process.platform === "win32")(
  "Dependabot mergeability retry",
  () => {
    it("retries UNKNOWN and merges once GitHub reports CLEAN", () => {
      const result = runAutoApprove(["UNKNOWN", "UNKNOWN", "CLEAN"]);
      expect(result.status).toBe(0);
      expect(result.queries).toHaveLength(3);
      expect(result.sleeps).toEqual([
        ["sleep", "5"],
        ["sleep", "5"],
      ]);
      expect(result.merges).toEqual([
        ["pr", "merge", "505", "-R", "hyperlight-dev/hyperagent", "--squash"],
      ]);
    });

    it("stops after six UNKNOWN responses without merging", () => {
      const result = runAutoApprove(["UNKNOWN"]);
      expect(result.status).toBe(0);
      expect(result.queries).toHaveLength(6);
      expect(result.sleeps).toHaveLength(5);
      expect(result.merges).toHaveLength(0);
      expect(result.stdout).toContain("remained UNKNOWN after 6 attempts");
    });

    it.each(["DIRTY", "BLOCKED"])(
      "does not merge after UNKNOWN becomes %s",
      (status) => {
        const result = runAutoApprove(["UNKNOWN", status]);
        expect(result.status).toBe(0);
        expect(result.queries).toHaveLength(2);
        expect(result.merges).toHaveLength(0);
      },
    );

    it("surfaces API errors instead of retrying or merging", () => {
      const result = runAutoApprove(["UNKNOWN", "API_ERROR"]);
      expect(result.status).not.toBe(0);
      expect(result.queries).toHaveLength(2);
      expect(result.merges).toHaveLength(0);
      expect(result.stderr).toContain("GitHub API unavailable");
    });
  },
);
