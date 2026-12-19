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
    gatheringAnswerTable,
    rankingItemTable,
    rankingItemContentTable,
    userTable,
} from "@/shared-backend/schema.js";
import { requireRankingItemDocument } from "@/shared/prioritizationItemContent.js";
import { MAX_SEED_GATHERING_RESPONSES_PER_CREATION } from "@/shared/gatheringLimits.js";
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
import { eligibleGatheringResponseVersions } from "./gatheringEligibility.js";
import { readGatheringAnswersByContentId } from "./gatheringPersistence.js";
import { eligibleMappingOpinions } from "./linkedMappingOpinions.js";
import { getSurveyConfigForConversation } from "./survey.js";

async function duplicateGatheringSettings({
    tx,
    conversationId,
    configId,
}: {
    tx: PostgresTransaction;
    conversationId: number;
    configId: number;
}) {
    const config = (
        await tx
            .select({
                gatheringMode: gatheringConfigTable.gatheringMode,
                responseVisibility: gatheringConfigTable.responseVisibility,
                allowNewResponses: gatheringConfigTable.allowNewResponses,
            })
            .from(gatheringConfigTable)
            .where(eq(gatheringConfigTable.id, configId))
    ).at(0);
    if (!config) throw new Error("Missing Gathering configuration");
    const fields = await readGatheringFormat({ tx, configId });
    const newIds = new Map(
        fields.map((field) => [field.fieldId, randomUUID()]),
    );
    function newFieldId(id: string) {
        const mapped = newIds.get(id);
        if (!mapped) throw new Error("Gathering seed has an unknown field");
        return mapped;
    }
    const eligible = eligibleGatheringResponseVersions({
        db: tx,
        conversationId,
    });
    const seeds = tx
        .select({ id: eligible.id, contentId: eligible.contentId })
        .from(eligible)
        .where(eq(eligible.isSeed, true))
        .orderBy(eligible.id)
        .limit(MAX_SEED_GATHERING_RESPONSES_PER_CREATION + 1)
        .as("organizer_seed_responses");
    // Measure the text in PostgreSQL before loading answers. Even a legal
    // number of responses can exceed the whole draft's byte budget.
    const roots = await tx
        .select({
            contentId: seeds.contentId,
            bytes: sql`coalesce(sum(octet_length(${gatheringAnswerTable.value})), 0)`.mapWith(
                Number,
            ),
        })
        .from(seeds)
        .leftJoin(
            gatheringAnswerTable,
            eq(gatheringAnswerTable.contentId, seeds.contentId),
        )
        .groupBy(seeds.id, seeds.contentId)
        .orderBy(seeds.id);
    if (roots.length > MAX_SEED_GATHERING_RESPONSES_PER_CREATION)
        throw httpErrors.badRequest(
            "Too many Gathering seed responses for a draft",
        );
    if (
        roots.reduce((total, row) => total + row.bytes, 0) >
        maxDraftDocumentBytes
    )
        throw httpErrors.badRequest("Draft content exceeds storage limit");
    const contentIds = roots.map((row) => row.contentId);
    const answers = await readGatheringAnswersByContentId({ tx, contentIds });
    return {
        gatheringMode: "new" as const,
        responseFormat: fields.map((field) => ({
            ...field,
            fieldId: newFieldId(field.fieldId),
        })),
        responseVisibility: config.responseVisibility,
        allowNewResponses:
            config.gatheringMode === "amend" || config.allowNewResponses,
        seedGatheringResponses: contentIds.map((id) => {
            const values = answers.get(id);
            if (values?.length !== fields.length)
                throw new Error("Gathering seed is missing a field answer");
            return values.map(({ fieldId, value }) => ({
                fieldId: newFieldId(fieldId),
                value,
            }));
        }),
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
                            eq(conversationDraftTable.conversationType, bookmarkMethod === "qv" || bookmarkMethod === "comparisons" ? "prioritizing" : bookmarkMethod),
                            bookmarkMethod === "qv" || bookmarkMethod === "comparisons"
                                ? eq(sql<string>`${conversationDraftTable.content}->>'prioritizationType'`, bookmarkMethod)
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
    // Review state, version pins and generation jobs belong to the source draft.
    const { content, linkedConversation, mappingSuggestions } =
        splitDraftDocument(source.document);
    const draft = readDraftContent({
        content,
        conversationType: source.conversationType,
    });
    const { projectId } = source;
    const communityResultsVisibility = readDraftCommunityResultsVisibility(content);
    if ("draftSlugId" in target && bookmarkMethod === "comparisons" &&
        draft.conversationType === "prioritizing" && draft.prioritizationType === "comparisons") {
        return {
            projectId,
            communityResultsVisibility,
            settings: {
                ...draft,
                surveyConfig: duplicateSurvey(draft.surveyConfig),
                externalSourceConfig: undefined,
            },
        };
    }
    if ("draftSlugId" in target && draft.conversationType === "polis") {
        return {
            projectId,
            communityResultsVisibility,
            settings: {
                ...draft,
                surveyConfig: duplicateSurvey(draft.surveyConfig),
                seedOpinionList: [
                    ...(mappingSuggestions ?? [])
                        .filter(({ accepted }) => accepted)
                        .map(({ content }) => content),
                    ...(draft.seedOpinionList ?? []),
                ],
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
        // An amendment inherits its format. Keep the organizer's answers usable
        // without carrying the selection or a live dependency into the new draft.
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
                    : responseVisibility ?? sourceConfig.visibility;
        }
    }
    // Drafts can be incomplete. Remap even answers whose field hasn't been saved yet.
    const ids = new Map<string, string>();
    function freshId(id: string) {
        const mapped = ids.get(id) ?? randomUUID();
        ids.set(id, mapped);
        return mapped;
    }
    return {
        projectId,
        communityResultsVisibility: gathering.gatheringMode === "new" ? communityResultsVisibility : undefined,
        settings: {
            ...draft,
            surveyConfig: duplicateSurvey(draft.surveyConfig),
            gathering: {
                gatheringMode: "new",
                responseFormat: fields?.map((field) => ({
                    ...field,
                    fieldId: freshId(field.fieldId),
                })),
                seedGatheringResponses: gathering.seedGatheringResponses?.map(
                    (answers) =>
                        answers.map((answer) => ({
                            ...answer,
                            fieldId: freshId(answer.fieldId),
                        })),
                ),
                allowNewResponses:
                    gathering.gatheringMode === "amend"
                        ? true
                        : gathering.allowNewResponses,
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
                await getSurveyConfigForConversation({ db: tx, conversationId }),
            ),
            gathering: await duplicateGatheringSettings({
                tx,
                conversationId,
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
