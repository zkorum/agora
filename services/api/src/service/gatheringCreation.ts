import { randomUUID } from "node:crypto";
import { httpErrors } from "@fastify/sensible";
import { and, asc, eq, gt, inArray, isNotNull, isNull, or } from "drizzle-orm";
import type { z } from "zod";
import type { PostgresTransaction } from "@/shared-backend/db.js";
import {
    conversationTable,
    userTable,
    gatheringConfigTable,
    gatheringFieldTable,
    gatheringResponseTable,
    gatheringResponseContentTable,
} from "@/shared-backend/schema.js";
import {
    createGatheringAnswerParser,
    type gatheringAnswers,
} from "@/shared/gathering.js";
import type { ConversationCreationInput } from "./conversationDraftContent.js";
import {
    getGatheringPermissions,
    lockGatheringConversation,
    readGatheringFormat,
} from "./gatheringAccess.js";
import {
    gatheringProjectCapabilityCondition,
    gatheringResponseEligibleForCopy,
} from "./gatheringEligibility.js";
import {
    insertInitialGatheringResponses,
    readGatheringAnswersByContentId,
    type GatheringResponseOwner,
} from "./gatheringPersistence.js";

type Answers = z.infer<typeof gatheringAnswers>;
type GatheringInput = Extract<
    ConversationCreationInput,
    { conversationType: "gathering" }
>["gathering"];

/** Copying creates account-owned roots, so take the account locks before project/conversation locks. */
export async function lockGatheringCopyAuthors({
    tx,
    input,
    userId,
    targetProjectId,
}: {
    tx: PostgresTransaction;
    input: GatheringInput;
    userId: string;
    targetProjectId: number;
}): Promise<ReadonlySet<string>> {
    if (input.gatheringMode === "new") return new Set<string>();
    if (input.gatheringMode === "linked_amend") {
        // Do not require the source still to exist before the draft claim can replay.
        // Find and lock eligible account owners in lifecycle order without an unbounded IN list.
        const authors = tx
            .select({ id: gatheringResponseTable.authorId })
            .from(conversationTable)
            .innerJoin(
                gatheringResponseTable,
                and(
                    eq(
                        gatheringResponseTable.configId,
                        conversationTable.gatheringConfigId,
                    ),
                    eq(
                        gatheringResponseTable.conversationId,
                        conversationTable.id,
                    ),
                ),
            )
            .where(
                and(
                    eq(
                        conversationTable.slugId,
                        input.sourceConversationSlugId,
                    ),
                    eq(conversationTable.projectId, targetProjectId),
                    isNotNull(conversationTable.currentContentId),
                    isNull(conversationTable.deletedAt),
                    eq(conversationTable.isImporting, false),
                    gatheringProjectCapabilityCondition({
                        db: tx,
                        userId,
                        projectId: targetProjectId,
                        capabilities: ["conversation_edit"],
                    }),
                    gatheringResponseEligibleForCopy(tx),
                    eq(gatheringResponseTable.isSeed, false),
                ),
            );
        const accounts = await tx
            .select({ id: userTable.id })
            .from(userTable)
            .where(
                and(
                    or(
                        eq(userTable.id, userId),
                        inArray(userTable.id, authors),
                    ),
                    eq(userTable.isDeleted, false),
                    isNull(userTable.authRestrictedAt),
                ),
            )
            .orderBy(userTable.id)
            .for("no key update");
        return new Set(accounts.map((account) => account.id));
    }
    const source = (
        await tx
            .select({
                id: conversationTable.id,
                projectId: conversationTable.projectId,
            })
            .from(conversationTable)
            .where(
                and(
                    eq(
                        conversationTable.slugId,
                        input.sourceConversationSlugId,
                    ),
                    eq(conversationTable.conversationType, "gathering"),
                    isNotNull(conversationTable.currentContentId),
                ),
            )
    ).at(0);
    if (source === undefined)
        throw httpErrors.notFound("Source Gathering not found");
    const access = await getGatheringPermissions({
        tx,
        userId,
        projectId: source.projectId,
    });
    if (!access.canEdit)
        throw httpErrors.forbidden("Source Gathering management required");
    const roots = await tx
        .select({ authorId: gatheringResponseTable.authorId })
        .from(gatheringResponseTable)
        .where(
            and(
                eq(gatheringResponseTable.conversationId, source.id),
                inArray(
                    gatheringResponseTable.slugId,
                    input.selectedResponses.map(
                        (response) => response.responseSlugId,
                    ),
                ),
            ),
        );
    const userIds = [
        ...new Set([
            userId,
            ...roots.flatMap((root) =>
                root.authorId === null ? [] : [root.authorId],
            ),
        ]),
    ].sort();
    const accounts = await tx
        .select({ id: userTable.id })
        .from(userTable)
        .where(
            and(
                inArray(userTable.id, userIds),
                eq(userTable.isDeleted, false),
                isNull(userTable.authRestrictedAt),
            ),
        )
        .orderBy(userTable.id)
        .for("no key update");
    if (accounts.length !== userIds.length)
        throw httpErrors.conflict("Source author unavailable");
    return new Set(accounts.map((account) => account.id));
}

/** Runs inside conversation creation; selected text is resolved from source versions, not the client. */
export async function prepareGatheringCreation({
    tx,
    input,
    userId,
    lockedSourceUserIds,
}: {
    tx: PostgresTransaction;
    input: GatheringInput;
    userId: string;
    lockedSourceUserIds: ReadonlySet<string>;
}) {
    async function resolveSource() {
        if (input.gatheringMode === "new")
            return {
                source: undefined,
                format: input.responseFormat,
                selectedResponses: [],
                visibility: input.responseVisibility,
            };
        const source = await lockGatheringConversation({
            tx,
            conversationSlugId: input.sourceConversationSlugId,
            accessMode: "write",
        });
        const access = await getGatheringPermissions({
            tx,
            userId,
            projectId: source.projectId,
        });
        if (!access.canEdit)
            throw httpErrors.forbidden("Source Gathering management required");
        if (
            (input.gatheringMode === "amend" ||
                source.communityResultsVisibility !== null) &&
            source.config.responseVisibility === "facilitators" &&
            input.responseVisibility === "everyone"
        ) {
            throw httpErrors.forbidden(
                "Private source responses cannot become public copies",
            );
        }
        return {
            source,
            format: await readGatheringFormat({
                tx,
                configId: source.config.id,
            }),
            selectedResponses:
                input.gatheringMode === "amend"
                    ? input.selectedResponses
                    : undefined,
            visibility:
                input.responseVisibility ?? source.config.responseVisibility,
        };
    }
    const { source, format, selectedResponses, visibility } =
        await resolveSource();
    const targetFields = format.map((field) => ({
        ...field,
        fieldId: randomUUID(),
    }));
    const parseAnswers = createGatheringAnswerParser(format);
    // The input parser fills omitted optional fields. A stored version, however,
    // must already contain one answer per field in format order.
    const remapAnswers = (answers: Answers) =>
        parseAnswers(answers).map(({ value }, index) => ({
            fieldId: targetFields[index].fieldId,
            value,
        }));
    // Direct amendments copy their bounded selection. Linked amendments walk the
    // whole eligible set under the source lock, keeping only one page of answer text.
    async function populateCopies({
        conversationId,
        configId,
    }: {
        conversationId: number;
        configId: number;
    }) {
        if (source === undefined || selectedResponses?.length === 0) return;
        const batchSize = 256;
        let afterId: number | undefined;
        do {
            const rows = await tx
                .select({
                    id: gatheringResponseTable.id,
                    slugId: gatheringResponseTable.slugId,
                    isSeed: gatheringResponseTable.isSeed,
                    authorId: gatheringResponseTable.authorId,
                    contentId: gatheringResponseContentTable.id,
                    sourceVersion: gatheringResponseContentTable.publicId,
                })
                .from(gatheringResponseTable)
                .innerJoin(
                    gatheringResponseContentTable,
                    eq(
                        gatheringResponseContentTable.id,
                        gatheringResponseTable.currentContentId,
                    ),
                )
                .where(
                    and(
                        eq(gatheringResponseTable.conversationId, source.id),
                        eq(gatheringResponseTable.configId, source.config.id),
                        afterId === undefined
                            ? undefined
                            : gt(gatheringResponseTable.id, afterId),
                        selectedResponses === undefined
                            ? undefined
                            : inArray(
                                  gatheringResponseTable.slugId,
                                  selectedResponses.map(
                                      (selected) => selected.responseSlugId,
                                  ),
                              ),
                        gatheringResponseEligibleForCopy(tx),
                        gatheringProjectCapabilityCondition({
                            db: tx,
                            userId,
                            projectId: source.projectId,
                            capabilities: ["conversation_edit"],
                        }),
                    ),
                )
                .orderBy(asc(gatheringResponseTable.id))
                .limit(selectedResponses?.length ?? batchSize);
            const bySlug = new Map(rows.map((row) => [row.slugId, row]));
            const ordered =
                selectedResponses === undefined
                    ? rows
                    : selectedResponses.map((selected) => {
                          const row = bySlug.get(selected.responseSlugId);
                          if (row === undefined)
                              throw httpErrors.conflict(
                                  "Source response unavailable",
                              );
                          if (row.sourceVersion !== selected.sourceVersion)
                              throw httpErrors.conflict(
                                  "Source response changed",
                              );
                          return row;
                      });
            const answersByContent = await readGatheringAnswersByContentId({
                tx,
                contentIds: rows.map((row) => row.contentId),
            });
            const copies = ordered.map((row) => {
                let owner: GatheringResponseOwner;
                if (row.isSeed) {
                    owner = { isSeed: true, authorId: null };
                } else {
                    if (
                        row.authorId === null ||
                        !lockedSourceUserIds.has(row.authorId)
                    )
                        throw httpErrors.conflict("Source author changed");
                    owner = { isSeed: false, authorId: row.authorId };
                }
                const answers = answersByContent.get(row.contentId);
                if (answers?.length !== targetFields.length)
                    throw new Error("Incomplete Gathering response version");
                return {
                    owner,
                    source: {
                        conversationId: source.id,
                        conversationSlugId: source.slugId,
                        contentId: row.contentId,
                    },
                    answers: remapAnswers(answers),
                };
            });
            await insertInitialGatheringResponses({
                tx,
                conversationId,
                configId,
                responses: copies,
            });
            afterId =
                selectedResponses === undefined && rows.length === batchSize
                    ? rows.at(-1)?.id
                    : undefined;
        } while (afterId !== undefined);
    }
    const seeds = input.seedGatheringResponses.map((answers) => {
        try {
            return remapAnswers(answers);
        } catch {
            throw httpErrors.badRequest(
                input.gatheringMode === "linked_amend"
                    ? "Assign the draft seed answers to the current source fields or remove them before publishing"
                    : "Invalid seed Gathering answers",
            );
        }
    });
    const config = (
        await tx
            .insert(gatheringConfigTable)
            .values({
                gatheringMode: input.gatheringMode === "new" ? "new" : "amend",
                responseVisibility: visibility,
                allowNewResponses: input.allowNewResponses,
            })
            .returning()
    ).at(0);
    if (config === undefined)
        throw httpErrors.internalServerError("Gathering creation failed");
    await tx.insert(gatheringFieldTable).values(
        targetFields.map((targetField, index) => ({
            id: targetField.fieldId,
            configId: config.id,
            position: index + 1,
            label: targetField.label,
            required: targetField.required,
            characterLimit: targetField.characterLimit,
        })),
    );
    return {
        configId: config.id,
        sourceConversationId: source?.id,
        populate: async (conversationId: number) => {
            await populateCopies({ conversationId, configId: config.id });
            await insertInitialGatheringResponses({
                tx,
                conversationId,
                configId: config.id,
                responses: seeds.map((answers) => ({
                    owner: {
                        isSeed: true,
                        authorId: null,
                    } satisfies GatheringResponseOwner,
                    answers,
                    source: undefined,
                })),
            });
        },
    };
}
