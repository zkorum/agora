// @ts-check
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

const script = fileURLToPath(new URL("./update-agora.sh", import.meta.url));
const hook = "https://api.netlify.com/build_hooks/synthetic-hook";
const driver = `
docker() {
  [[ "$PWD" == "$EXPECTED_DIRECTORY" ]] || return 90
  [[ "$1" == compose && "$2" == -f && "$3" == docker-compose-production.yml ]] || return 91
  shift 3
  echo "call: $*" >&2
  [[ "$FAIL_STEP" != "$*" ]] || return 42
}
curl() {
  echo "call: hook" >&2
  [[ "$*" != *"synthetic-hook"* && "$*" == *"--data {}"* ]] || return 92
  read -r config
  [[ "$config" == 'url = "${hook}"' ]] || return 93
  [[ "$FAIL_STEP" != hook ]] || return 28
  echo "$HTTP_STATUS"
}
script=$1
shift
source "$script"
`;

const backend = [
  "config --quiet",
  "pull",
  "up -d --pull never",
  "exec -T nginx nginx -t",
  "exec -T nginx nginx -s reload",
];
const both = [...backend, "hook"];

/** @type {Array<{
 *   name: string, calls: string[], status: number,
 *   args?: string[], url?: string, fail?: string, http?: string
 * }>} */
const scenarios = [
  { name: "updates EC2 before requesting a build", calls: both, status: 0 },
  { name: "backend needs no hook", args: ["backend"], url: "", calls: backend, status: 0 },
  { name: "frontend needs no Docker", args: ["frontend"], calls: ["hook"], status: 0 },
  { name: "rejects an unknown mode", args: ["backnd"], calls: [], status: 2 },
  { name: "rejects a missing hook before updating EC2", url: "", calls: [], status: 1 },
  { name: "rejects a malformed hook", url: "synthetic-hook", calls: [], status: 1 },
  { name: "does not retry a lost hook response", fail: "hook", calls: both, status: 1 },
  { name: "rejects a hook redirect", http: "302", calls: both, status: 1 },
  ...backend.map((fail, i) => ({
    name: `stops after failed ${fail}`,
    fail,
    calls: backend.slice(0, i + 1),
    status: 42,
  })),
];

for (const { name, calls, status, args = [], url = hook, fail = "", http = "202" } of scenarios) {
  test(`update helper ${name}`, (t) => {
    const home = mkdtempSync(join(tmpdir(), "agora-update-"));
    t.after(() => rmSync(home, { recursive: true, force: true }));
    const dir = join(home, ".config", "agora");
    if (url) {
      mkdirSync(dir, { recursive: true });
      writeFileSync(join(dir, "netlify-hook"), `${url}\n`);
    }
    const result = spawnSync(
      "bash",
      ["-c", driver, "update-helper-test", script, ...args],
      {
        cwd: home,
        encoding: "utf8",
        timeout: 5000,
        env: {
          HOME: home,
          EXPECTED_DIRECTORY: dirname(script),
          FAIL_STEP: fail,
          HTTP_STATUS: http,
        },
      }
    );
    assert.equal(result.error, undefined);
    assert.equal(result.status, status, result.stderr);
    assert.doesNotMatch(result.stdout + result.stderr, /synthetic-hook/);
    assert.deepEqual(
      Array.from(result.stderr.matchAll(/^call: (.*)$/gm), (match) => match[1]),
      calls
    );
  });
}
