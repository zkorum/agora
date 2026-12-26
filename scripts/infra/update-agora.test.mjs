// @ts-check
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

const script = fileURLToPath(new URL("./update-agora.sh", import.meta.url));
const hook = "https://api.netlify.com/build_hooks/synthetic-hook";
const driver = `
docker() {
  [[ "$PWD" == "$EXPECTED_DIRECTORY" ]] || return 90
  if [[ "$*" == "compose version" ]]; then return 0; fi
  [[ "$1" == compose && "$2" == -f && "$3" == "$EXPECTED_FILE" ]] || return 91
  shift 3
  while [[ "$1" == --env-file ]]; do
    [[ -f "$2" ]] || return 94
    shift 2
  done
  if [[ "$*" == "exec -T nginx curl "* ]]; then
    case "$*" in
      *'--json {"conversationSlugId":"readiness"} http://api:8080/api/v1/conversation/indexing') target=api ;;
      *'http://app/index.html') target=app ;;
      *) return 95 ;;
    esac
    echo "call: probe $target" >&2
    if [[ "$FAIL_STEP" == "probe $target" ]]; then echo 503
    elif [[ "$FAIL_STEP" == slow && ! -f retried ]]; then touch retried; echo 302
    else echo 200
    fi
    return
  fi
  echo "call: $*" >&2
  [[ "$FAIL_STEP" != "$*" ]] || return 42
  if [[ "$*" == "config --images"* ]]; then echo "quay.io/zkorum/agora-api:$IMAGE_TAG"; fi
}
sleep() { SECONDS=$((SECONDS + 90)); }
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
  "probe api",
  "probe app",
  "exec -T nginx nginx -t",
  "exec -T nginx nginx -s reload",
];
const both = [...backend, "hook"];

/** @type {Array<{
 *   name: string, calls: string[], status: number,
 *   args?: string[], url?: string, fail?: string, http?: string, files?: string[]
 * }>} */
const scenarios = [
  { name: "updates EC2 before requesting a build", calls: both, status: 0 },
  { name: "backend needs no hook", args: ["backend"], url: "", calls: backend, status: 0 },
  { name: "frontend needs no Docker", args: ["frontend"], calls: ["hook"], status: 0 },
  { name: "pulls before migration without starting services", args: ["pull"], calls: ["pull"], status: 0 },
  { name: "uses the host Compose filename", files: ["docker-compose.yml"],
    args: ["pull"], calls: ["pull"], status: 0 },
  { name: "refuses to deploy with a comparison copy beside the host file",
    files: ["docker-compose.yml", "docker-compose-production.yml"],
    args: ["apply"], calls: [], status: 1 },
  { name: "applies local images without pulling", args: ["apply"], calls: backend.slice(2), status: 0 },
  ...[["all"], ["backend"], ["apply"], ["apply", "app", "nginx"]].map((args) => ({
    name: `protects Nginx during maintenance: ${args.join(" ")}`, args,
    files: ["docker-compose-production.yml", "vhosts/maintenance/enabled"], calls: [], status: 1,
  })),
  { name: "waits past a redirect before reloading", args: ["reload"], fail: "slow",
    calls: ["probe api", ...backend.slice(3)], status: 0 },
  { name: "checks only the API while Vue is stopped", args: ["apply", "api"],
    files: ["docker-compose-production.yml", "vhosts/maintenance/enabled"],
    calls: ["up -d --no-deps --pull never api", "probe api"], status: 0 },
  { name: "reload checks both services during maintenance", args: ["reload"],
    files: ["docker-compose-production.yml", "vhosts/maintenance/enabled"],
    calls: backend.slice(3), status: 0 },
  { name: "applies only selected workers", args: ["apply", "math-updater", "export-worker"],
    calls: ["up -d --no-deps --pull never math-updater export-worker"], status: 0 },
  { name: "rejects pull options as service names", args: ["pull", "--include-deps"], calls: [], status: 2 },
  { name: "rejects unsafe tags", args: ["set", "api", "tag\nOTHER=bad"], calls: [], status: 2 },
  { name: "rejects an unknown mode", args: ["backnd"], calls: [], status: 2 },
  { name: "rejects a missing hook before updating EC2", url: "", calls: [], status: 1 },
  { name: "rejects a malformed hook", url: "synthetic-hook", calls: [], status: 1 },
  { name: "does not retry a lost hook response", fail: "hook", calls: both, status: 1 },
  { name: "rejects a hook redirect", http: "302", calls: both, status: 1 },
  ...backend.map((fail, i) => ({
    name: `stops after failed ${fail}`,
    fail,
    calls: [...backend.slice(0, i + 1), ...(fail.startsWith("probe ") ? [fail] : [])],
    status: fail.startsWith("probe ") ? 1 : 42,
  })),
];

for (const { name, calls, status, args = [], url = hook, fail = "", http = "202",
  files = ["docker-compose-production.yml"] } of scenarios) {
  test(`update helper ${name}`, (t) => {
    const home = mkdtempSync(join(tmpdir(), "agora-update-"));
    t.after(() => rmSync(home, { recursive: true, force: true }));
    const helper = join(home, "update-agora.sh");
    copyFileSync(script, helper);
    mkdirSync(join(home, "vhosts", "maintenance"), { recursive: true });
    for (const file of files) writeFileSync(join(home, file), "services: {}\n");
    const dir = join(home, ".config", "agora");
    if (url) {
      mkdirSync(dir, { recursive: true });
      writeFileSync(join(dir, "netlify-hook"), `${url}\n`);
    }
    const result = spawnSync(
      "bash",
      ["-c", driver, "update-helper-test", helper, ...args],
      {
        cwd: home,
        encoding: "utf8",
        timeout: 5000,
        env: {
          HOME: home,
          EXPECTED_DIRECTORY: home,
          EXPECTED_FILE: files[0],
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

test("service pins survive failed updates and never rewrite secrets", (t) => {
  const home = mkdtempSync(join(tmpdir(), "agora-tags-"));
  t.after(() => rmSync(home, { recursive: true, force: true }));
  const helper = join(home, "update-agora.sh");
  copyFileSync(script, helper);
  const pins = join(home, "image-tags.env");
  writeFileSync(join(home, "docker-compose.yml"), "services: {}\n");
  const env = join(home, ".env");
  writeFileSync(env, "PEPPERS=private-synthetic\n");
  function run(mode = "", name = "", tag = "", fail = "", status = 0) {
    const result = spawnSync("bash", ["-c", driver, "test", helper, mode, name, tag], {
      encoding: "utf8",
      env: { EXPECTED_DIRECTORY: home, EXPECTED_FILE: "docker-compose.yml", FAIL_STEP: fail, IMAGE_TAG: tag },
    });
    assert.equal(result.status, status, result.stderr);
    assert.doesNotMatch(result.stdout + result.stderr, /private-synthetic/);
    return result.stderr;
  }
  assert.doesNotMatch(run("set", "all", "v2"), /call: (pull|up)/);
  assert.doesNotMatch(run("set", "math-updater", "v3"), /call: (pull|up)/);
  const staged = "RELEASE_TAG=v2\nMATH_UPDATER_IMAGE_TAG=v3\n";
  assert.equal(readFileSync(pins, "utf8"), staged);
  run("service", "api", "v4", "pull api", 42);
  run("service", "api", "v4", "probe api", 1);
  run("service", "api", "v4", "exec -T nginx nginx -t", 42);
  assert.equal(readFileSync(pins, "utf8"), staged);
  const calls = run("service", "api", "v4");
  assert.match(calls, /call: pull api\ncall: up -d --no-deps --pull never api\n/);
  assert.match(calls, /nginx -s reload/);
  assert.equal(readFileSync(pins, "utf8"), staged + "API_IMAGE_TAG=v4\n");
  run("set", "api", "--reset");
  assert.equal(readFileSync(pins, "utf8"), staged);
  run("set", "all", "v5");
  assert.equal(readFileSync(pins, "utf8"), "RELEASE_TAG=v5\n");
  assert.equal(readFileSync(env, "utf8"), "PEPPERS=private-synthetic\n");
});
