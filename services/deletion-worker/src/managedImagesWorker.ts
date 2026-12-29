import { reportCleanupFailure } from "./cleanupLogger.js";
import { dependencyCall } from "./shared-backend/dependencyDiagnostics.js";
import { DeleteObjectCommand, S3Client } from "@aws-sdk/client-s3";
import {
  and,
  asc,
  eq,
  isNotNull,
  isNull,
  lte,
  notExists,
  or,
  sql,
} from "drizzle-orm";
import { drizzle } from "drizzle-orm/postgres-js";
import { setTimeout as sleep } from "node:timers/promises";
import postgres from "postgres";
import { z } from "zod";
import {
  managedImageObjectKey,
  managedImageVariantKey,
  managedImageVariants,
} from "./shared-backend/managedImageStorage.js";
import { expireAbuseReports } from "./abuseReportRetention.js";
import {
  mediaAssetTable as media,
  abuseEvidenceTable as evidence,
  organizationLocalizationTable as localization,
  organizationTable as organization,
  projectContentTable as content,
  projectExternalOrganizationTable as external,
  projectOrganizationAttributionTable as credit,
  projectTable as project,
} from "./shared-backend/schema.js";

const mode = z.enum(["once", "worker"]).parse(process.argv[2]);
const env = z
  .object({
    DELETION_WORKER_CONNECTION_STRING: z.string().min(1),
    MANAGED_MEDIA_S3_BUCKET: z.string().min(1),
    MANAGED_MEDIA_S3_REGION: z.string().min(1).optional(),
    DELETION_WORKER_INTERVAL_SECONDS: z.coerce
      .number()
      .int()
      .min(1)
      .max(86400)
      .default(3600),
  })
  .parse(process.env);
const client = postgres(env.DELETION_WORKER_CONNECTION_STRING, {
  onnotice: () => undefined,
  max: 1,
  connect_timeout: 10,
  connection: { TimeZone: "UTC", statement_timeout: 30000, lock_timeout: 5000 },
});
const db = drizzle({ client });
const storage = new S3Client({ region: env.MANAGED_MEDIA_S3_REGION });
const controller = new AbortController();
const stop = () => controller.abort();
process.once("SIGINT", stop);
process.once("SIGTERM", stop);

const hasNoReferences = and(
  notExists(
    db.select({ id: evidence.reportId }).from(evidence)
      .where(and(eq(evidence.mediaAssetId, media.id), isNull(evidence.releasedAt)))
  ),
  notExists(
    db.select({ id: content.id })
      .from(project)
      .innerJoin(content, eq(content.id, project.currentContentId))
      .where(and(
        eq(media.projectId, project.id),
        eq(content.bannerMediaAssetId, media.id),
        isNull(project.deletedAt),
        isNull(content.deletedAt)
      ))
  ),
  notExists(
    db
      .select({ id: organization.id })
      .from(organization)
      .where(
        or(
          eq(organization.logoMediaAssetId, media.id),
          eq(organization.coverMediaAssetId, media.id)
        )
      )
  ),
  notExists(
    db
      .select({ id: localization.id })
      .from(localization)
      .where(eq(localization.logoMediaAssetId, media.id))
  ),
  notExists(
    db.select({ id: credit.id })
      .from(external)
      .innerJoin(credit, eq(credit.externalOrganizationId, external.id))
      .innerJoin(project, eq(project.id, credit.projectId))
      .where(and(
        eq(media.projectId, project.id),
        eq(external.logoMediaAssetId, media.id),
        isNull(external.deletedAt),
        isNull(credit.deletedAt),
        isNull(project.deletedAt)
      ))
  )
);

async function sweep() {
  await expireAbuseReports(db);
  const candidates = await db
    .select({ id: media.id })
    .from(media)
    .where(
      and(
        isNull(media.deletedAt),
        hasNoReferences,
        or(
          isNotNull(media.attachedAt),
          lte(media.expiresAt, sql`clock_timestamp()`)
        )
      )
    )
    // Unattempted assets first, then the least recently attempted retries.
    // Keep the rotation durable across one-shot runs and worker restarts.
    .orderBy(sql`${media.retiredAt} asc nulls first`, asc(media.id))
    .limit(100);
  let failures = 0;
  let firstError: unknown;
  for (const { id } of candidates) {
    if (controller.signal.aborted) break;
    try {
      const asset = await db.transaction(async (tx) => {
        await tx
          .select({ id: media.id })
          .from(media)
          .where(eq(media.id, id))
          .for("update");
        // Recheck after attaining the same lock used to attach an upload.
        const [claimed] = await tx
          .update(media)
          .set({
            retiredAt: sql`clock_timestamp()`,
          })
          .where(
            and(
              eq(media.id, id),
              isNull(media.deletedAt),
              hasNoReferences,
              or(
                isNotNull(media.attachedAt),
                lte(media.expiresAt, sql`clock_timestamp()`)
              )
            )
          )
          .returning({ slugId: media.slugId });
        return claimed;
      });
      if (!asset) continue;
      const assetSlugId = asset.slugId;
      const keys = [
        ...managedImageVariants.map((variant) =>
          managedImageVariantKey({ assetSlugId, variant })
        ),
        managedImageObjectKey(assetSlugId),
      ];
      for (const key of keys) {
        await dependencyCall({
          dependency: "s3",
          operation: "DeleteObject",
          purpose: "managed_media",
          region: env.MANAGED_MEDIA_S3_REGION,
          run: () => storage.send(
            new DeleteObjectCommand({
              Bucket: env.MANAGED_MEDIA_S3_BUCKET,
              Key: key,
            }),
            {
              abortSignal: AbortSignal.any([
                controller.signal,
                AbortSignal.timeout(30_000),
              ]),
            }
          ),
        });
      }
      await db
        .update(media)
        .set({ deletedAt: new Date() })
        .where(eq(media.id, id));
    } catch (error) {
      if (!controller.signal.aborted) {
        failures++;
        firstError ??= error;
      }
    }
  }
  if (failures) reportCleanupFailure({ job: "images", count: failures, error: firstError });
  return failures;
}

try {
  do {
    const failures = await sweep();
    if (mode === "once") {
      process.exitCode = failures || controller.signal.aborted ? 1 : 0;
      break;
    }
    if (!controller.signal.aborted)
      await sleep(env.DELETION_WORKER_INTERVAL_SECONDS * 1000, undefined, {
        signal: controller.signal,
      });
  } while (!controller.signal.aborted);
} catch (error) {
  if (!(controller.signal.aborted && error instanceof Error && error.name === "AbortError")) {
    reportCleanupFailure({ job: "images", error });
    process.exitCode = 1;
  }
} finally {
  try {
    await client.end({ timeout: 5 });
  } finally {
    storage.destroy();
  }
}
