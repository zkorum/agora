import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { cp, mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import test from "node:test";
import { copyV1Migrations } from "../services/api/scripts/copy_drizzle_v1_migrations.mjs";
import { buildCoordinatedMigrations } from "../services/api/scripts/stage_coordinated_migration.mjs";
import { reviewedMigrations } from "../services/api/scripts/reviewed_drizzle_migrations.mjs";

const serviceDirectory = fileURLToPath(
  new URL("../services/api/", import.meta.url)
);
const plan = await buildCoordinatedMigrations({ serviceDirectory });
function sql(version) {
  const item = plan.phases.find(({ name }) => name.startsWith(`${version}__`));
  assert.ok(item, `Missing ${version}`);
  return item.sql;
}

test("checked-in fractional phases match the prepared sources and ordered plan", async () => {
  assert.deepEqual(
    plan.phases.map(({ name }) => name.split("__")[0]),
    ["V0120", "V0120.1", "V0120.2", "V0120.3", "V0120.4", "V0120.5", "V0120.6"]
  );
  for (const item of plan.artifacts) {
    assert.equal(
      await readFile(
        new URL(
          `../services/api/database/flyway/${item.name}`,
          import.meta.url
        ),
        "utf8"
      ),
      item.sql
    );
  }
  const deployment = reviewedMigrations.find(
    ({ source }) => source === plan.source
  );
  assert.equal(deployment?.sourceSha256, plan.sourceSha256);
  assert.deepEqual(
    deployment?.files,
    plan.artifacts.map(({ name, sql }) => ({
      name,
      sha256: createHash("sha256").update(sql).digest("hex"),
    }))
  );
});

test("the reviewed receipt and translation migrations cannot be switched to autocommit", async (t) => {
  const flywayDirectory = await mkdtemp(join(tmpdir(), "agora-flyway-"));
  t.after(() => rm(flywayDirectory, { recursive: true, force: true }));
  const shipped = join(serviceDirectory, "database/flyway");
  await cp(shipped, flywayDirectory, {
    recursive: true,
    filter: (path) => path === shipped || /\.sql(?:\.conf)?$/.test(path),
  });
  const verify = () =>
    copyV1Migrations({
      sourceDirectory: join(serviceDirectory, "drizzle"),
      flywayDirectory,
      dryRun: true,
    });
  assert.deepEqual(await verify(), []);
  const files = await readdir(flywayDirectory);
  for (const version of ["V0131", "V0132"]) {
    const migration = files.find(
      (name) => name.startsWith(`${version}__`) && name.endsWith(".sql")
    );
    assert.ok(migration, `Missing ${version}`);
    const sidecar = join(flywayDirectory, `${migration}.conf`);
    await writeFile(sidecar, "executeInTransaction=false\n", { flag: "wx" });
    await assert.rejects(verify(), /Unexpected Flyway sidecar/);
    await rm(sidecar);
  }
});

test("restaging both upgrade packages reproduces the reviewed manifest", async (t) => {
  const directory = await mkdtemp(join(tmpdir(), "agora-restage-"));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const coexistence = reviewedMigrations.find(({ files }) =>
    files.some(({ name }) => name.startsWith("V0125__"))
  );
  assert.ok(coexistence);
  // Restaging recreates missing files, so verify the shipped SQL and
  // transaction sidecars before writing anything in the temporary copy.
  for (const { name, sha256 } of coexistence.files) {
    const bytes = await readFile(join(serviceDirectory, "database/flyway", name));
    assert.equal(createHash("sha256").update(bytes).digest("hex"), sha256, name);
  }
  const inputs = [
    "scripts",
    "database/flyway",
    `drizzle/${plan.source}`,
    `drizzle/${coexistence.source}`,
  ];
  for (const relative of inputs) {
    const input = join(serviceDirectory, relative);
    await cp(input, join(directory, relative), {
      recursive: true,
      filter: (path) => path === input || /\.(?:mjs|sql|sql\.conf)$/.test(path),
    });
  }
  for (const flags of [[], ["--coexistence"]]) {
    execFileSync(process.execPath, [
      join(directory, "scripts/stage_coordinated_migration.mjs"),
      ...flags,
      "--write",
    ]);
  }
  const manifest = pathToFileURL(
    join(directory, "scripts/reviewed_drizzle_migrations.mjs")
  );
  assert.deepEqual(
    (await import(manifest.href)).reviewedMigrations,
    reviewedMigrations
  );
});

test("data prerequisites precede role requirements and vote ownership constraints", () => {
  const base = sql("V0120.1");
  assert.match(
    base,
    /ALTER TABLE "organization_membership" ADD COLUMN "role" "organization_role";/
  );
  assert.doesNotMatch(
    base,
    /ADD CONSTRAINT "(vote_current_content_owner_fk|vote_participant_account_fk)"/
  );
  assert.match(sql("V0120.3"), /SET role = 'admin'\s+WHERE \(role IS NULL\)/);
  assert.match(sql("V0120.3"), /INSERT INTO vote_content/);
  assert.match(sql("V0120.5"), /ALTER COLUMN role SET NOT NULL/);
  assert.match(
    sql("V0120.4"),
    /ADD CONSTRAINT "vote_current_content_owner_fk"/
  );
});

test("cutover does not cast old enum labels or run serializer-only timestamp alterations", () => {
  const base = sql("V0120.1");
  assert.match(sql("V0120"), /ADD VALUE 'gathering' BEFORE 'polis'/);
  assert.doesNotMatch(base, /ADD VALUE/);
  assert.match(
    base,
    /ALTER TYPE "conversation_type" RENAME VALUE 'ranking' TO 'prioritizing'/
  );
  assert.doesNotMatch(base, /DROP TYPE "conversation_type"/);
  assert.doesNotMatch(base, /SET DATA TYPE timestamp/);
  const functions = base.slice(base.indexOf("CREATE OR REPLACE FUNCTION"));
  assert.doesNotMatch(functions, /\bmaxdiff_result(?:_id)?\b|'ranking'/);
  for (const name of [
    "dirty",
    "dirty_from_inserted_comparisons",
    "dirty_from_updated_comparisons",
    "dirty_from_deleted_comparisons",
    "dirty_from_deleted_user",
  ]) {
    assert.match(
      functions,
      new RegExp(
        `CREATE OR REPLACE FUNCTION mark_ranking_scoring_input_${name}\\(`
      )
    );
  }
});

test("frozen evidence and legacy context are not fabricated or silently discarded", () => {
  const data = sql("V0120.3");
  assert.doesNotMatch(
    data,
    /(?:UPDATE|INSERT INTO|DELETE FROM)\s+(?:ranking_input_|ranking_conversation_stats_|analysis_input_snapshot|analysis_snapshot_result)/i
  );
  const contract = sql("V0120.4");
  assert.ok(
    contract.indexOf("Legacy group context requires classification") <
      contract.indexOf('DROP COLUMN "group_sources_snapshot"')
  );
  assert.match(
    sql("V0120.6"),
    /Reconcile active organizations without an active Admin/
  );
});

test("large-table builds and keyset backfills have the required nontransactional sidecars", () => {
  assert.match(sql("V0120.2"), /CREATE (?:UNIQUE )?INDEX CONCURRENTLY/);
  assert.doesNotMatch(sql("V0120.2"), /IF NOT EXISTS/);
  for (const version of ["V0120.2", "V0120.3"]) {
    const item = plan.phases.find(({ name }) =>
      name.startsWith(`${version}__`)
    );
    assert.ok(item);
    assert.equal(item.transactional, false);
    assert.equal(
      plan.artifacts.find(({ name }) => name === `${item.name}.conf`)?.sql,
      "executeInTransaction=false\n"
    );
    if (version === "V0120.3") {
      assert.match(item.sql, /mb_high_water/);
      assert.match(item.sql, /ORDER BY id LIMIT mb_size/);
      assert.doesNotMatch(item.sql, /mb_cursor IS NULL OR/);
      assert.match(item.sql, /COMMIT;/);
      assert.match(item.sql, /DROP PROCEDURE/);
    }
  }
  assert.match(sql("V0120.4"), /NOT VALID/);
  assert.doesNotMatch(sql("V0120.4"), /VALIDATE CONSTRAINT/);
  assert.match(
    sql("V0120.5"),
    /VALIDATE CONSTRAINT "vote_current_content_owner_fk"/
  );
});

test("only new empty-table indexes remain synchronous; changed unique indexes build before replacement", () => {
  assert.equal(
    [...sql("V0120.1").matchAll(/CREATE (?:UNIQUE )?INDEX /g)].length,
    46
  );
  assert.equal(
    [...sql("V0120.2").matchAll(/CREATE (?:UNIQUE )?INDEX CONCURRENTLY /g)]
      .length,
    35
  );
  for (const name of [
    "phone_hash_active_unique",
    "zk_passport_nullifier_active_unique",
    "email_active_unique",
  ]) {
    assert.ok(!sql("V0120.2").includes(name));
  }
  const name = "realtime_event_outbox_conversation_replay_idx";
  const indexSql = sql("V0120.2");
  const created = indexSql.indexOf(`INDEX CONCURRENTLY "${name}__v0120"`);
  const dropped = indexSql.indexOf(`DROP INDEX CONCURRENTLY "${name}"`);
  const renamed = indexSql.indexOf(`ALTER INDEX "${name}__v0120" RENAME`);
  assert.ok(created >= 0 && created < dropped && dropped < renamed);
});
