import { and, count, eq, exists, inArray, isNull, or, sql } from "drizzle-orm";
import type { PostgresJsDatabase } from "drizzle-orm/postgres-js";
import { z } from "zod";
import type { Dto } from "@/shared/types/dto.js";
import { getPrimaryDatabase } from "@/shared-backend/db.js";
import { readKnownActivities } from "@/shared-backend/activityParticipation.js";
import {
    visitKey,
    visitRetentionSeconds,
} from "@/shared-backend/participantVisits.js";
import type { Valkey } from "@/shared-backend/valkey.js";
import {
    conversationTable as activity,
    conversationContentTable as content,
    projectTable as project,
    projectContentTable as overview,
    projectPublicSlugTable as address,
    surveyResponseTable as survey,
    surveyAnswerTable as surveyAnswer,
    surveyAnswerOptionTable as surveySelection,
    rankingConversationConfigTable as ranking,
    projectContentTranslationTable as pt,
    conversationContentTranslationTable as ct,
    conversationTranslationTargetLanguageTable as target,
    organizationTable as org,
    organizationLocalizationTable as localized,
    projectOrganizationOwnershipTable as ownership,
} from "@/shared-backend/schema.js";
import {
    activeProjectContent,
    publishedConversation,
} from "./participantConversationAccess.js";
import { localizedProjectContent } from "./explore/projects.js";

type GuestRequest = z.infer<typeof Dto.guestHistoryRequest>;
export type HistoryDestination = GuestRequest["visits"][number] & {
    projectId?: number;
};
type Visits = z.infer<typeof Dto.participantHistoryResponse>["visits"];

const invitationProof = z.object({
    projectAddress: z.string(),
    projectId: z.number().int(),
    visitedAt: z.number().int(),
});

function readInvitationProof(value: string | undefined) {
    if (!value) return undefined;
    try {
        return invitationProof.parse(JSON.parse(value));
    } catch {
        return undefined;
    }
}

// An activity is a destination in its own right. Its parent may supply a
// public link, but never supplies proof that the viewer opened an invitation.
export async function resolveHistory({
    db,
    userId,
    language,
    destinations,
    valkey,
}: {
    db: PostgresJsDatabase;
    userId: string | undefined;
    language: GuestRequest["language"];
    destinations: HistoryDestination[];
    valkey?: Valkey;
}): Promise<Visits> {
    const primary = getPrimaryDatabase(db);
    const cutoff = Date.now() - visitRetentionSeconds * 1000;
    const recent = destinations.filter((v) => v.visitedAt > cutoff);
    if (recent.length === 0) return [];
    const localizedProject = localizedProjectContent({
        db: primary,
        displayLanguage: language,
        requirePublicAddress: true,
    });
    const projects = recent.filter((v) => v.kind === "project");
    const slugs = recent.flatMap((v) =>
        v.kind === "activity" ? [v.conversationSlugId] : [],
    );
    const invitations = projects.flatMap((v) =>
        v.projectAddress.startsWith("p_") ? [v.projectAddress.slice(2)] : [],
    );
    // A public address can be reassigned. A version the visitor actually saw
    // identifies the original project, but never grants invitation access.
    const sourceVersions = projects.flatMap((v) =>
        v.projectIdentity && !v.projectAddress.startsWith("p_")
            ? [v.projectIdentity]
            : [],
    );
    const identities = sourceVersions.length
        ? await primary
              .select({ version: overview.publicId, id: overview.projectId })
              .from(overview)
              .where(inArray(overview.publicId, sourceVersions))
        : [];
    const byVersion = new Map(identities.map((row) => [row.version, row.id]));
    const publicVisits = projects
        .filter(
            (v) =>
                v.projectId === undefined &&
                !v.projectIdentity &&
                !v.projectAddress.startsWith("p_"),
        )
        .map((v) => v.projectAddress);
    const claims = publicVisits.length
        ? await primary
              .select({ slug: address.slug, id: address.projectId })
              .from(address)
              .where(inArray(address.slug, publicVisits))
        : [];
    const activities = slugs.length
        ? await primary
              .select({
                  id: activity.id,
                  projectId: activity.projectId,
                  conversationSlugId: activity.slugId,
                  title: content.title,
                  description: content.bodyPlainText,
                  conversationType: activity.conversationType,
                  prioritization: activity.prioritizationType,
                  comparison: ranking.rankingMode,
                  closed: activity.isClosed,
                  translatedTitle: ct.translatedTitle,
                  translatedBody: ct.translatedBodyPlainText,
              })
              .from(activity)
              .innerJoin(project, eq(project.id, activity.projectId))
              .innerJoin(overview, activeProjectContent)
              .innerJoin(content, eq(content.id, activity.currentContentId))
              .leftJoin(ranking, eq(ranking.id, activity.rankingConfigId))
              .leftJoin(
                  ct,
                  and(
                      eq(ct.conversationContentId, content.id),
                      eq(ct.displayLanguageCode, language),
                      // Match the active source, including unknown language on both sides.
                      sql`${ct.sourceLanguageCode} is not distinct from ${content.sourceLanguageCode}`,
                      or(
                          and(
                              eq(
                                  activity.languageSettingsSource,
                                  "project_inherited",
                              ),
                              eq(project.dynamicTranslationEnabled, true),
                              localizedProject.configuredLanguage,
                          ),
                          and(
                              eq(
                                  activity.languageSettingsSource,
                                  "conversation_override",
                              ),
                              eq(activity.dynamicTranslationEnabled, true),
                              exists(
                                  primary
                                      .select({ id: target.id })
                                      .from(target)
                                      .where(
                                          and(
                                              eq(
                                                  target.conversationId,
                                                  activity.id,
                                              ),
                                              eq(target.languageCode, language),
                                              isNull(target.deletedAt),
                                          ),
                                      ),
                              ),
                          ),
                      ),
                  ),
              )
              .where(
                  and(publishedConversation, inArray(activity.slugId, slugs)),
              )
        : [];
    const parents = await primary
        .select({
            id: project.id,
            slugId: project.slugId,
            publicSlug: address.slug,
            title: localizedProject.title,
            description: localizedProject.description,
        })
        .from(project)
        .innerJoin(overview, activeProjectContent)
        .leftJoin(
            address,
            and(
                eq(address.projectId, project.id),
                eq(address.isCurrent, true),
                eq(project.directoryVisibility, "listed"),
            ),
        )
        .leftJoin(pt, localizedProject.translationMatch)
        .where(
            and(
                isNull(project.deletedAt),
                or(
                    inArray(project.id, [
                        ...claims.map((c) => c.id),
                        ...byVersion.values(),
                        ...activities.map((a) => a.projectId),
                        ...projects.flatMap((p) =>
                            p.projectId ? [p.projectId] : [],
                        ),
                    ]),
                    inArray(project.slugId, invitations),
                ),
            ),
        );
    const proofs =
        userId && valkey && parents.length
            ? await valkey.mget(
                  parents.map((p) =>
                      visitKey({
                          userId,
                          destination: `invitation:${String(p.id)}`,
                      }),
                  ),
              )
            : [];
    const links = new Map<
        number,
        { projectAddress: string; invitationExpiresAt?: number }
    >();
    for (const [index, parent] of parents.entries()) {
        // History's link is also its Share target. Prefer a current public
        // address; keep the independent invitation proof for later unlisting.
        if (parent.publicSlug) {
            links.set(parent.id, { projectAddress: parent.publicSlug });
            continue;
        }
        const invitation = `p_${parent.slugId}`;
        const proof = readInvitationProof(proofs[index]?.toString());
        const openedAt =
            proof?.projectId === parent.id &&
            proof.projectAddress === invitation
                ? proof.visitedAt
                : projects.find((v) => v.projectAddress === invitation)
                      ?.visitedAt;
        if (openedAt !== undefined && openedAt > cutoff) {
            links.set(parent.id, {
                projectAddress: invitation,
                invitationExpiresAt: openedAt + visitRetentionSeconds * 1000,
            });
        }
    }
    const opened = projects.flatMap((v) => {
        const id =
            v.projectId ??
            (v.projectIdentity && !v.projectAddress.startsWith("p_")
                ? byVersion.get(v.projectIdentity)
                : claims.find((c) => c.slug === v.projectAddress)?.id);
        const parent = parents.find((p) =>
            id !== undefined
                ? p.id === id
                : `p_${p.slugId}` === v.projectAddress,
        );
        const link = parent && links.get(parent.id);
        return parent && link ? [{ parent, link, visit: v }] : [];
    });
    const ids = [...new Set(opened.map((p) => p.parent.id))];
    const [counts, answers, owners] = ids.length
        ? await Promise.all([
              primary
                  .select({ projectId: activity.projectId, total: count() })
                  .from(activity)
                  .innerJoin(project, eq(project.id, activity.projectId))
                  .where(
                      and(
                          publishedConversation,
                          inArray(activity.projectId, ids),
                      ),
                  )
                  .groupBy(activity.projectId),
              userId
                  ? primary
                        .selectDistinct({ id: survey.projectId })
                        .from(survey)
                        .innerJoin(
                            surveyAnswer,
                            eq(surveyAnswer.surveyResponseId, survey.id),
                        )
                        .innerJoin(
                            surveySelection,
                            eq(surveySelection.surveyAnswerId, surveyAnswer.id),
                        )
                        .where(
                            and(
                                eq(survey.participantId, userId),
                                inArray(survey.projectId, ids),
                                isNull(survey.withdrawnAt),
                                isNull(surveyAnswer.deletedAt),
                                isNull(surveySelection.deletedAt),
                            ),
                        )
                  : [],
              primary
                  .select({
                      id: ownership.projectId,
                      name: org.displayName,
                      translation: localized.displayName,
                  })
                  .from(ownership)
                  .innerJoin(org, eq(org.id, ownership.organizationId))
                  .leftJoin(
                      localized,
                      and(
                          eq(localized.organizationId, org.id),
                          eq(localized.languageCode, language),
                      ),
                  )
                  .where(
                      and(
                          inArray(ownership.projectId, ids),
                          isNull(ownership.deletedAt),
                          isNull(org.deletedAt),
                          eq(org.directoryVisibility, "listed"),
                      ),
                  ),
          ])
        : [[], [], []];
    const known = userId
        ? await readKnownActivities({
              db: primary,
              userId,
              ids: activities.map((a) => a.id),
              projectIds: ids,
          })
        : [];
    const totals = new Map(counts.map((row) => [row.projectId, row.total]));
    const participated = new Set(known.map((row) => row.id));
    const participatedProjects = new Set([
        ...answers.map((row) => row.id),
        ...known.map((row) => row.projectId),
    ]);
    const visits: Visits = [];
    for (const v of recent) {
        if (v.kind === "project") {
            const match = opened.find((p) => p.visit === v);
            if (!match) continue;
            const { parent, link } = match;
            visits.push({
                kind: v.kind,
                ...link,
                visitedAt: v.visitedAt,
                title: parent.title,
                description: parent.description ?? undefined,
                organization: owners
                    .filter((o) => o.id === parent.id)
                    .map((o) => o.translation ?? o.name)
                    .join(", "),
                conversationCount: totals.get(parent.id) ?? 0,
                participated: participatedProjects.has(parent.id),
            });
        } else {
            const row = activities.find(
                (a) => a.conversationSlugId === v.conversationSlugId,
            );
            if (!row) continue;
            const parent = parents.find((p) => p.id === row.projectId);
            visits.push({
                kind: v.kind,
                conversationSlugId: v.conversationSlugId,
                visitedAt: v.visitedAt,
                title: row.translatedTitle ?? row.title,
                description: row.translatedBody ?? row.description ?? undefined,
                projectTitle: parent?.title,
                projectAddress: links.get(row.projectId)?.projectAddress,
                invitationExpiresAt: links.get(row.projectId)
                    ?.invitationExpiresAt,
                conversationType: row.conversationType,
                method:
                    row.prioritization === "qv"
                        ? "qv"
                        : (row.comparison ?? undefined),
                closed: row.closed,
                participated: participated.has(row.id),
            });
        }
    }
    return visits;
}
