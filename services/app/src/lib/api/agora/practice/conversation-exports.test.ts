import { strFromU8, unzipSync } from "fflate";
import { expect, test } from "vitest";

import { createPracticeConversationExports } from "./conversation-exports.js";

function practice() {
  let time = Date.UTC(2026, 0, 1);
  const source = createPracticeConversationExports({
    conversationId: "mapping",
    hasOpinions: true,
    now: () => time,
  });
  return {
    source,
    advance: (ms: number) => {
      time += ms;
    },
  };
}

test("active requests are idempotent for the same options and do not bypass the cooldown", async () => {
  const { source, advance } = practice();
  const options = { format: "xlsx", includeVotes: false } as const;
  expect(await source.readiness()).toEqual({
    status: "ready",
    canIncludeVotes: false,
  });
  await expect(
    source.request({ ...options, includeVotes: true }),
  ).rejects.toThrow();
  const queued = await source.request(options);
  if (!queued.success || queued.status !== "queued")
    throw new Error("Expected an export");
  expect((await source.status(queued.exportSlugId)).status).toBe("processing");
  expect((await source.readiness()).status).toBe("active");
  expect(await source.request(options)).toEqual(queued);
  expect(await source.request({ ...options, format: "parquet" })).toEqual({
    success: false,
    reason: "active_export_in_progress",
  });
  advance(1000);
  expect((await source.readiness()).status).toBe("cooldown");
  expect(await source.request(options)).toMatchObject({
    status: "cooldown_active",
  });
  expect(await source.history()).toHaveLength(1);
});

test("history lists only the seven newest nonexpired requests", async () => {
  const { source, advance } = practice();
  const requested = [];
  for (let i = 0; i < 8; i++) {
    const queued = await source.request({
      format: "xlsx",
      includeVotes: false,
    });
    if (!queued.success || queued.status !== "queued")
      throw new Error("Expected an export");
    requested.unshift(queued.exportSlugId);
    advance(120_000);
  }
  const history = await source.history();
  expect(history.map((row) => row.exportSlugId)).toEqual(requested.slice(0, 7));
  advance(30 * 24 * 60 * 60 * 1000);
  const expired = await source.status(history[0].exportSlugId);
  expect(expired.status).toBe("expired");
  expect(expired).not.toHaveProperty("bundle");
  expect(await source.history()).toEqual([]);
  expect((await source.readiness()).status).toBe("ready");
});

test.each(["xlsx", "parquet"] as const)(
  "the %s sample supplies exactly one native download with no individual votes or survey answers",
  async (format) => {
    const { source, advance } = practice();
    const queued = await source.request({ format, includeVotes: false });
    if (!queued.success || queued.status !== "queued")
      throw new Error("Expected an export");
    advance(1000);
    const report = await source.status(queued.exportSlugId);
    if (report.status !== "completed" || !report.bundle)
      throw new Error("Missing artifact");
    expect(report).not.toHaveProperty("files");
    expect(source.acceptsDownload(report.bundle)).toBe(true);
    expect(
      source.acceptsDownload({ ...report.bundle, downloadUrl: "data:,other" }),
    ).toBe(false);
    const bytes = Buffer.from(
      report.bundle.downloadUrl.split(",")[1],
      "base64",
    );
    expect(report.bundle.fileSize).toBe(bytes.length);
    const archive = unzipSync(bytes);
    if (format === "xlsx") {
      expect(report.bundle.fileName).toBe("activity.xlsx");
      const workbook = strFromU8(archive["xl/workbook.xml"]);
      expect(workbook).toContain('name="Statements"');
      expect(workbook).not.toContain('name="Votes"');
      expect(workbook).not.toContain('name="Survey answers"');
    } else {
      expect(report.bundle.fileName).toBe("activity-data.zip");
      expect(archive["datapackage.json"]).toBeDefined();
      expect(strFromU8(archive["data/statements.parquet"].subarray(0, 4))).toBe(
        "PAR1",
      );
      expect(archive["data/effective-votes.parquet"]).toBeUndefined();
      expect(archive["data/survey-answers.parquet"]).toBeUndefined();
    }
    expect(Object.keys(archive).some((path) => path.endsWith(".csv"))).toBe(
      false,
    );
  },
);
