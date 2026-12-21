import type { Valkey } from "@/shared-backend/valkey.js";
import {
    reportedCondition,
    reportedCount,
} from "./abuseReport/facilitatorReview.js";
import { httpErrors } from "@fastify/sensible";
import { and, count, desc, eq, isNull, ne, or, sql } from "drizzle-orm";
import { currentOpinionSourceCondition } from "@/shared-backend/opinionEligibility.js";
import {
    publishedTotals,
    searchPageIds,
    type PublishedCounts,
} from "./moderationSearch.js";
import type { PostgresJsDatabase } from "drizzle-orm/postgres-js";
import type { z } from "zod";
import { getPrimaryDatabase } from "@/shared-backend/db.js";
import {
    conversationTable,
    opinionTable,
    opinionModerationTable,
    opinionContentTable,
    opinionContentTranslationTable,
    userTable,
    projectTable,
} from "@/shared-backend/schema.js";
import { organizationRolesWithCapability } from "@/shared/organizationAccess.js";
import type { SupportedDisplayLanguageCodes } from "@/shared/languages.js";
import type { Dto } from "@/shared/types/dto.js";
import { canAccessProject, publishedSource } from "./draftManagementAccess.js";
import { fetchOpinionsByPostId, opinionSearchCondition } from "./comment.js";
import { readExistingConversationContent } from "./contentTranslation.js";
import { createContentTranslationAvailabilityService } from "./contentTranslationAvailability.js";
import { toInitialConversationDisplayContent } from "./conversationContent.js";
import { readSpokenLanguages } from "./language.js";
import {
    fetchModerationReportByCommentSlugId,
    moderateByCommentSlugId,
    withdrawModerationReportByCommentSlugId,
} from "./moderation.js";

interface AccountScope {
    db: PostgresJsDatabase;
    userId: string;
}
export async function listManagedMappingOpinions({
    db,
    userId,
    request,
    displayLanguage,
    pageSize = 30,
    metadataOnly = false,
    reportedOnly = false,
    onCounts,
    search,
}: AccountScope & {
    pageSize?: number;
    metadataOnly?: boolean;
    reportedOnly?: boolean;
    onCounts?: PublishedCounts;
    search?: string;
    request: z.infer<typeof Dto.managedMappingOpinionsRequest>;
    displayLanguage: SupportedDisplayLanguageCodes;
}): Promise<z.infer<typeof Dto.managedMappingOpinions>> {
    return await getPrimaryDatabase(db).transaction(
        async (tx) => {
            const scopes = await tx
                .select({
                    id: conversationTable.id,
                    method: conversationTable.conversationType,
                })
                .from(conversationTable)
                .innerJoin(
                    projectTable,
                    eq(projectTable.id, conversationTable.projectId),
                )
                .where(
                    and(
                        eq(
                            conversationTable.slugId,
                            request.conversationSlugId,
                        ),
                        publishedSource,
                        canAccessProject({
                            db: tx,
                            userId,
                            roles: organizationRolesWithCapability(
                                "conversation_moderate",
                            ),
                        }),
                    ),
                )
                .limit(1);
            const scope = scopes.at(0);
            if (!scope) throw httpErrors.notFound();
            if (scope.method !== "polis") return { kind: "other" };
            let cursor: Parameters<typeof fetchOpinionsByPostId>[0]["cursor"] =
                null;
            if (request.afterOpinionSlugId !== undefined) {
                const anchors = await tx
                    .select({
                        opinionSlugId: opinionTable.slugId,
                        opinionId: opinionTable.id,
                        createdAt: opinionTable.createdAt,
                    })
                    .from(opinionTable)
                    .where(
                        and(
                            eq(opinionTable.conversationId, scope.id),
                            eq(opinionTable.slugId, request.afterOpinionSlugId),
                        ),
                    )
                    .limit(1);
                const anchor = anchors.at(0);
                if (!anchor)
                    throw httpErrors.notFound("Statement page not found");
                cursor = { kind: "created", ...anchor };
            }
            const availability =
                await createContentTranslationAvailabilityService(
                    tx,
                ).getPreferredContentTranslationAvailabilityForConversation({
                    conversationSlugId: request.conversationSlugId,
                    displayLanguage,
                });
            const preferences = {
                displayLanguage,
                targetLanguage: displayLanguage,
                spokenLanguages: await readSpokenLanguages({ db: tx, userId }),
                translationAllowed: availability.isAllowed,
            };
            const localized = await readExistingConversationContent({
                db: tx,
                conversationSlugId: request.conversationSlugId,
                targetLanguageCode: preferences.targetLanguage,
            });
            if (!localized) throw httpErrors.notFound();
            const displayed = toInitialConversationDisplayContent({
                ...preferences,
                content: localized.content,
            });
            const title =
                displayed.status === "available"
                    ? displayed.content.title
                    : localized.content.variants.original?.title;
            if (title === undefined) throw httpErrors.notFound();
            let matchedIds: number[] | undefined;
            if (onCounts) {
                const collect =
                    search && !metadataOnly && !cursor && !reportedOnly;
                const groups = await tx
                    .select({
                        ...(collect
                            ? {
                                  ids: searchPageIds({
                                      id: opinionTable.id,
                                      order: sql`${desc(opinionTable.createdAt)}, ${desc(opinionTable.id)}`,
                                      pageSize,
                                  }),
                              }
                            : {}),
                        decision: opinionModerationTable.moderationAction,
                        reported: reportedCount({ tx, table: opinionTable }),
                        total: count(),
                    })
                    .from(opinionTable)
                    .innerJoin(
                        opinionContentTable,
                        eq(
                            opinionContentTable.id,
                            opinionTable.currentContentId,
                        ),
                    )
                    .leftJoin(
                        userTable,
                        eq(userTable.id, opinionTable.authorId),
                    )
                    .leftJoin(
                        opinionModerationTable,
                        and(
                            eq(
                                opinionModerationTable.opinionId,
                                opinionTable.id,
                            ),
                            isNull(opinionModerationTable.deletedAt),
                        ),
                    )
                    .leftJoin(
                        opinionContentTranslationTable,
                        and(
                            eq(
                                opinionContentTranslationTable.opinionContentId,
                                opinionContentTable.id,
                            ),
                            eq(
                                opinionContentTranslationTable.displayLanguageCode,
                                displayLanguage,
                            ),
                        ),
                    )
                    .where(
                        and(
                            eq(opinionTable.conversationId, scope.id),
                            currentOpinionSourceCondition(),
                            or(
                                isNull(opinionModerationTable.id),
                                ne(
                                    opinionModerationTable.moderationAction,
                                    "hide",
                                ),
                            ),
                            opinionSearchCondition({
                                search,
                                translationAllowed:
                                    preferences.translationAllowed,
                            }),
                        ),
                    )
                    .groupBy(opinionModerationTable.moderationAction);
                onCounts(publishedTotals(groups));
                if (collect)
                    matchedIds = groups.flatMap((group) => group.ids ?? []);
            }
            if (metadataOnly || matchedIds?.length === 0)
                return { kind: "mapping", title, items: [] };
            const page = await fetchOpinionsByPostId({
                db: tx,
                postId: scope.id,
                personalizationUserId: undefined,
                excludedOpinionSlugIds: [],
                filterTarget: request.filter === "all" ? "new" : request.filter,
                includeMoved: request.filter === "all",
                moderationSearch: matchedIds ?? search,
                reportedOnly: reportedOnly
                    ? reportedCondition({ tx, table: opinionTable })
                    : undefined,
                limit: pageSize + 1,
                cursor,
                displayContentPreferences: {
                    ...preferences,
                    viewerUserId: userId,
                },
            });
            const opinions = [...page.items.values()];
            const items = opinions
                .slice(0, pageSize)
                .map(
                    ({
                        opinionSlugId,
                        createdAt,
                        username,
                        moderation,
                        isSeed,
                        displayContent,
                    }) => ({
                        opinionSlugId,
                        createdAt,
                        username,
                        moderation,
                        isSeed,
                        displayContent,
                    }),
                );
            return {
                kind: "mapping",
                title,
                items,
                nextOpinionSlugId:
                    opinions.length > pageSize
                        ? (items.at(-1) ?? opinions[0]).opinionSlugId
                        : undefined,
            };
        },
        { isolationLevel: "repeatable read", accessMode: "read only" },
    );
}

export async function readManagedMappingOpinion({
    db,
    userId,
    request,
}: AccountScope & {
    request: z.infer<typeof Dto.managedMappingOpinionRequest>;
}) {
    return await getPrimaryDatabase(db).transaction(
        async (tx) =>
            await fetchModerationReportByCommentSlugId({
                db: tx,
                userId,
                commentSlugId: request.opinionSlugId,
                managementConversationSlugId: request.conversationSlugId,
            }),
        { isolationLevel: "repeatable read", accessMode: "read only" },
    );
}

export async function changeManagedMappingOpinion({
    db,
    userId,
    request,
    valkey,
}: AccountScope & {
    valkey?: Valkey;
    request: z.infer<typeof Dto.changeManagedMappingOpinionRequest>;
}) {
    const scope = {
        db,
        valkey,
        userId,
        commentSlugId: request.opinionSlugId,
        managementConversationSlugId: request.conversationSlugId,
    };
    if (request.action === "undo") {
        await withdrawModerationReportByCommentSlugId(scope);
    } else {
        await moderateByCommentSlugId({
            ...scope,
            moderationAction: "move",
            moderationReason: request.reason,
            moderationExplanation: request.explanation,
        });
    }
}
