import { randomUUID } from "node:crypto";
import { httpErrors } from "@fastify/sensible";
import { and, eq, exists, isNull, sql } from "drizzle-orm";
import type { PostgresTransaction } from "@/shared-backend/db.js";
import { currentRankingItemSourceCondition } from "@/shared-backend/opinionEligibility.js";
import {
    conversationDraftTable,
    conversationTable,
    projectTable,
    gatheringConfigTable,
    rankingItemTable,
    rankingItemContentTable,
    userTable,
} from "@/shared-backend/schema.js";
import { requireRankingItemDocument } from "@/shared/prioritizationItemContent.js";
import { MAX_SEED_OPINIONS_PER_SUBMISSION } from "@/shared/seedOpinions.js";
import {
    maxDraftDocumentBytes,
    readDraftContent,
    readDraftCommunityResultsVisibility,
    splitDraftDocument,
    type DraftContent,
} from "./conversationDraftContent.js";
import {
    activeDraft,
    draftSourceManagementRoles,
    eligibleOwners,
    publishedSource,
} from "./draftManagementAccess.js";
import { fetchCurrentConversationTypeSettings } from "./conversationTypeConfig.js";
import { readGatheringFormat } from "./gatheringAccess.js";
import { eligibleMappingOpinions } from "./linkedMappingOpinions.js";
import { resolveCurrentVersionPins } from "./draftLinkedConversation.js";
import { getSurveyConfigForConversation } from "./survey.js";

async function duplicateGatheringSettings({
    tx,
    configId,
}: {
    tx: PostgresTransaction;
    configId: number;
}) {
    const config = (
        await tx
            .select({
                responseVisibility: gatheringConfigTable.responseVisibility,
            })
            .from(gatheringConfigTable)
            .where(eq(gatheringConfigTable.id, configId))
    ).at(0);
    if (!config) throw new Error("Missing Gathering configuration");
    const fields = await readGatheringFormat({ tx, configId });
    return {
        gatheringMode: "new" as const,
        responseFormat: fields.map((field) => ({
            ...field,
            fieldId: randomUUID(),
        })),
        responseVisibility: config.responseVisibility,
    };
}

function duplicateSurvey(
    survey: Extract<
        DraftContent,
        { conversationType: "polis" }
    >["surveyConfig"],
) {
    if (!survey) return undefined;
    return {
        questions: survey.questions.map(
            ({ questionSlugId: _id, ...question }) => ({
                ...question,
                options: question.options.map(
                    ({ optionSlugId: _id, ...option }) => option,
                ),
            }),
        ),
    };
}

export async function readDraftForDuplicate({
    tx,
    userId,
    projectSlug,
    target,
    bookmarkMethod = "polis",
}: {
    tx: PostgresTransaction;
    userId: string;
    projectSlug: string;
    target: { draftId: string } | { draftSlugId: string };
    bookmarkMethod?: "polis" | "gathering" | "qv" | "comparisons";
}) {
    const sources = await tx
        .select({
            projectId: projectTable.id,
            conversationType: conversationDraftTable.conversationType,
            document: conversationDraftTable.content,
        })
        .from(projectTable)
        .innerJoin(
            conversationDraftTable,
            eq(conversationDraftTable.projectId, projectTable.id),
        )
        .where(
            and(
                eq(projectTable.slug, projectSlug),
                isNull(projectTable.deletedAt),
                "draftId" in target
                    ? eq(conversationDraftTable.id, target.draftId)
                    : and(
                          eq(conversationDraftTable.slugId, target.draftSlugId),
                          eq(
                              conversationDraftTable.conversationType,
                              bookmarkMethod === "qv" ||
                                  bookmarkMethod === "comparisons"
                                  ? "prioritizing"
                                  : bookmarkMethod,
                          ),
                          bookmarkMethod === "qv" ||
                              bookmarkMethod === "comparisons"
                              ? eq(
                                    sql<string>`coalesce(${conversationDraftTable.content}->>'prioritizationType', 'comparisons')`,
                                    bookmarkMethod,
                                )
                              : undefined,
                      ),
                activeDraft,
                exists(
                    eligibleOwners({
                        db: tx,
                        userId,
                        roles: draftSourceManagementRoles,
                    }).for("share"),
                ),
            ),
        )
        .for("share");
    const source = sources.at(0);
    if (!source) throw httpErrors.notFound("Conversation draft not found");
    const { content, linkedConversation, mappingSuggestions } =
        splitDraftDocument(source.document);
    const draft = readDraftContent({
        content,
        conversationType: source.conversationType,
    });
    const { projectId } = source;
    const communityResultsVisibility =
        readDraftCommunityResultsVisibility(content);
    if (
        "draftSlugId" in target &&
        bookmarkMethod === "comparisons" &&
        draft.conversationType === "prioritizing" &&
        draft.prioritizationType !== "qv"
    ) {
        return {
            projectId,
            communityResultsVisibility,
            settings: {
                ...draft,
                prioritizationType: "comparisons" as const,
                surveyConfig: duplicateSurvey(draft.surveyConfig),
                externalSourceConfig: undefined,
            },
        };
    }
    if ("draftSlugId" in target && draft.conversationType === "polis") {
        const adopted = (mappingSuggestions ?? [])
            .filter(({ accepted }) => accepted)
            .map(({ content }) => content);
        if (adopted.length) {
            if (
                linkedConversation?.sourceType !== "gathering" ||
                !linkedConversation.selectedResponses?.length
            )
                throw httpErrors.conflict("Missing Gathering selection");
            const gatherings = await tx
                .select({ conversationId: conversationTable.id })
                .from(conversationTable)
                .where(
                    and(
                        eq(conversationTable.projectId, projectId),
                        eq(conversationTable.conversationType, "gathering"),
                        eq(
                            conversationTable.slugId,
                            linkedConversation.sourceConversationSlugId,
                        ),
                        publishedSource,
                    ),
                )
                .for("share");
            const gathering = gatherings.at(0);
            if (!gathering)
                throw httpErrors.conflict("Gathering source unavailable");
            await resolveCurrentVersionPins({
                tx,
                conversationId: gathering.conversationId,
                selection: linkedConversation,
            });
        }
        return {
            projectId,
            communityResultsVisibility,
            settings: {
                ...draft,
                surveyConfig: duplicateSurvey(draft.surveyConfig),
                seedOpinionList: [...adopted, ...(draft.seedOpinionList ?? [])],
            },
        };
    }
    if (draft.conversationType !== "gathering" || !draft.gathering) {
        return {
            projectId,
            communityResultsVisibility,
            settings:
                "surveyConfig" in draft
                    ? {
                          ...draft,
                          surveyConfig: duplicateSurvey(draft.surveyConfig),
                      }
                    : draft,
        };
    }

    const { gathering } = draft;
    let responseVisibility = gathering.responseVisibility;
    let fields =
        gathering.gatheringMode === "new"
            ? gathering.responseFormat
            : undefined;
    if (gathering.gatheringMode === "amend") {
        const slug =
            linkedConversation?.sourceConversationSlugId ??
            gathering.sourceConversationSlugId;
        if (slug !== undefined) {
            const configs = await tx
                .select({
                    configId: gatheringConfigTable.id,
                    visibility: gatheringConfigTable.responseVisibility,
                })
                .from(conversationTable)
                .innerJoin(
                    gatheringConfigTable,
                    eq(
                        gatheringConfigTable.id,
                        conversationTable.gatheringConfigId,
                    ),
                )
                .where(
                    and(
                        eq(conversationTable.projectId, projectId),
                        eq(conversationTable.slugId, slug),
                        publishedSource,
                    ),
                );
            const sourceConfig = configs.at(0);
            if (!sourceConfig)
                throw httpErrors.conflict(
                    "Gathering source format unavailable",
                );
            fields = await readGatheringFormat({
                tx,
                configId: sourceConfig.configId,
            });
            responseVisibility =
                sourceConfig.visibility === "facilitators"
                    ? "facilitators"
                    : (responseVisibility ?? sourceConfig.visibility);
        }
    }
    return {
        projectId,
        communityResultsVisibility:
            gathering.gatheringMode === "new"
                ? communityResultsVisibility
                : undefined,
        settings: {
            ...draft,
            surveyConfig: duplicateSurvey(draft.surveyConfig),
            gathering: {
                gatheringMode: "new",
                responseFormat: fields?.map((field) => ({
                    ...field,
                    fieldId: randomUUID(),
                })),
                responseVisibility,
            },
        } satisfies DraftContent,
    };
}

/** Read organizer seeds and settings in the snapshot that authorized the source. */
export async function readSettingsForDuplicate({
    tx,
    conversationId,
    gatheringConfigId,
}: {
    tx: PostgresTransaction;
    conversationId: number;
    gatheringConfigId: number | null;
}): Promise<DraftContent> {
    if (gatheringConfigId !== null) {
        return {
            conversationType: "gathering",
            surveyConfig: duplicateSurvey(
                await getSurveyConfigForConversation({
                    db: tx,
                    conversationId,
                }),
            ),
            gathering: await duplicateGatheringSettings({
                tx,
                configId: gatheringConfigId,
            }),
        };
    }
    const params = { db: tx, conversationId };
    const settings = await fetchCurrentConversationTypeSettings(params);
    const type = settings.presentation;
    if (type.conversationType === "gathering")
        throw new Error("Missing Gathering configuration");
    const allowParticipantStatements = settings.participantStatements.supported
        ? settings.participantStatements.enabled
        : false;
    if (type.conversationType === "polis") {
        const eligible = eligibleMappingOpinions({ tx, conversationId });
        const seeds = await tx
            .select({ content: eligible.content })
            .from(eligible)
            .where(eq(eligible.isSeed, true))
            .orderBy(eligible.id)
            .limit(MAX_SEED_OPINIONS_PER_SUBMISSION + 1);
        if (seeds.length > MAX_SEED_OPINIONS_PER_SUBMISSION)
            throw httpErrors.badRequest(
                "Too many Mapping seed opinions for a draft",
            );
        return {
            ...type,
            surveyConfig: duplicateSurvey(
                await getSurveyConfigForConversation(params),
            ),
            allowParticipantStatements,
            aiLabelingEnabled: settings.aiLabelingEnabled,
            preferredOpinionGroupCount: settings.preferredOpinionGroupCount,
            seedOpinionList: seeds.map((row) => row.content),
        };
    }
    const seeds = tx
        .select({
            id: rankingItemTable.id,
            position: rankingItemTable.position,
            content: rankingItemContentTable.content,
        })
        .from(rankingItemTable)
        .leftJoin(userTable, eq(userTable.id, rankingItemTable.authorId))
        .innerJoin(
            rankingItemContentTable,
            eq(rankingItemContentTable.id, rankingItemTable.currentContentId),
        )
        .where(
            and(
                eq(rankingItemTable.conversationId, conversationId),
                eq(rankingItemTable.isSeed, true),
                currentRankingItemSourceCondition(),
            ),
        )
        .as("organizer_seed_items");
    // There is no product limit on item count. Check the minimum storage cost
    // in PostgreSQL before transferring potentially large historical documents.
    const [size] = await tx
        .select({
            bytes: sql<number>`coalesce(sum(octet_length(${seeds.content}) + 3), 0)`.mapWith(
                Number,
            ),
        })
        .from(seeds);
    if (size.bytes > maxDraftDocumentBytes)
        throw httpErrors.badRequest("Draft content exceeds storage limit");
    const documents = (
        await tx
            .select({ content: seeds.content })
            .from(seeds)
            .orderBy(seeds.position, seeds.id)
    ).map((row) => requireRankingItemDocument(row.content));
    return type.prioritizationType === "qv"
        ? {
              ...type,
              surveyConfig: duplicateSurvey(
                  await getSurveyConfigForConversation(params),
              ),
              seedStatements: documents.map((content) => ({ content })),
          }
        : {
              ...type,
              surveyConfig: duplicateSurvey(
                  await getSurveyConfigForConversation(params),
              ),
              allowParticipantStatements,
              seedOpinionList: documents,
          };
}
