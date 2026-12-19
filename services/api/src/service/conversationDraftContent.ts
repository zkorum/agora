import { httpErrors } from "@fastify/sensible";
import { createHash } from "node:crypto";
import { z } from "zod";
import { generateRandomSlugId } from "@/shared/slugId.js";
import { MAX_BYTES_RICH_TEXT_HTML } from "@/shared/shared.js";
import { MAX_SEED_OPINIONS_PER_SUBMISSION } from "@/shared/seedOpinions.js";
import {
    normalizeUserRichTextHtml,
    normalizePrioritizationItemHtml,
} from "@/shared/richTextHtml.js";
import { mergePrioritizationItemContent } from "@/shared/prioritizationItemContent.js";
import type { ParticipationMode } from "@/shared/participationMode.js";
import { Dto } from "@/shared/types/dto.js";
import { validateSeedOpinionAdditions } from "@/shared/utils/seedOpinions.js";
import {
    createGatheringAnswerParser,
    gatheringCreation,
    gatheringVisibility,
} from "@/shared/gathering.js";
import {
    getManualMultilingualSettingsFromProjectLanguageSettings,
    type InheritableProjectLanguageSettingsInput,
} from "./translationLanguageSetting.js";

export type DraftContent = z.infer<typeof Dto.conversationDraftContent>;
export type DraftLinkedConversation = z.infer<
    typeof Dto.draftLinkedConversation
>;

// Only a claimed, managed draft can request whole-source capture. Direct create
// keeps its existing explicit selection and private-source restrictions.
const linkedAmendmentCreation =
    Dto.createNewConversationRequest.options[0].extend({
        gathering: gatheringCreation.options[1]
            .omit({ selectedResponses: true })
            .extend({
                gatheringMode: z.literal("linked_amend"),
                responseVisibility: gatheringVisibility.optional(),
            }),
    });
export type ConversationCreationInput =
    | z.infer<typeof Dto.createNewConversationRequest>
    | z.infer<typeof linkedAmendmentCreation>;

const draftDocument = z.record(z.string(), z.unknown());

export function validateGatheringDraftSeedResponses({
    format,
    responses,
}: {
    format: Parameters<typeof createGatheringAnswerParser>[0];
    responses: Parameters<ReturnType<typeof createGatheringAnswerParser>>[0][];
}) {
    const parse = createGatheringAnswerParser(format);
    try {
        for (const answers of responses) parse(answers);
    } catch {
        throw httpErrors.badRequest("Invalid seed Gathering answers");
    }
}

export function readMappingDraftSeeds({
    draftSlugId,
    document,
    seeds,
}: {
    draftSlugId: string;
    document: unknown;
    seeds: readonly string[];
}) {
    const stored = z
        .array(Dto.draftSeedSlugId)
        .optional()
        .parse(draftDocument.parse(document).draftSeedSlugIds);
    if (
        stored &&
        (stored.length !== seeds.length ||
            new Set(stored).size !== seeds.length)
    )
        throw new Error("Stored draft seed IDs do not match the seed list");
    // Older drafts can expose stable IDs on a read without mutating the draft.
    // The first save materializes these IDs under the draft lock.
    return seeds.map((content, index) => ({
        content,
        draftSeedSlugId:
            stored?.[index] ??
            createHash("sha256")
                .update(`mapping-draft-seed:${draftSlugId}:${String(index)}`)
                .digest()
                .subarray(0, 16)
                .toString("base64url"),
    }));
}

export function retainMappingDraftSeedIds({
    previous,
    next,
}: {
    previous: ReturnType<typeof readMappingDraftSeeds>;
    next: readonly string[];
}) {
    if (
        previous.length === next.length &&
        previous.every(({ content }, index) => content === next[index])
    )
        return previous.map(({ draftSeedSlugId }) => draftSeedSlugId);
    const idsByContent = new Map<string, string | undefined>();
    for (const { content, draftSeedSlugId } of previous)
        idsByContent.set(
            content,
            idsByContent.has(content) ? undefined : draftSeedSlugId,
        );
    return next.map(
        (content) =>
            (next.indexOf(content) === next.lastIndexOf(content)
                ? idsByContent.get(content)
                : undefined) ?? generateRandomSlugId(16),
    );
}

export function prioritizingDraftSeedItems(content: DraftContent): string[] {
    if (content.conversationType !== "prioritizing") return [];
    if (content.prioritizationType === "qv")
        return content.seedStatements?.map(({ content }) => content) ?? [];
    return content.prioritizationType === "comparisons"
        ? (content.seedOpinionList ?? [])
        : [];
}

export function applyDraftSeedItemChanges({
    draftSlugId,
    document,
    seeds,
    items,
    itemOrder,
}: {
    draftSlugId: string;
    document: unknown;
    seeds: readonly string[];
    items?: z.infer<typeof Dto.draftSeedItemChange>[];
    itemOrder?: string[];
}) {
    const current = new Map(
        readMappingDraftSeeds({ draftSlugId, document, seeds }).map((seed) => [
            seed.draftSeedSlugId,
            seed,
        ]),
    );
    for (const item of items ?? []) {
        if (item.kind === "remove") current.delete(item.draftSeedItemSlugId);
        else
            current.set(item.draftSeedItemSlugId, {
                draftSeedSlugId: item.draftSeedItemSlugId,
                content: normalizePrioritizationItemHtml(item.content),
            });
    }
    let rows = [...current.values()];
    if (itemOrder) {
        const ordered = [...new Set(itemOrder)].flatMap((id) => {
            const row = current.get(id);
            return row ? [row] : [];
        });
        const included = new Set(ordered);
        // Keep concurrent additions in their existing slots; reorder only
        // surviving items named in the facilitator's ordering change.
        const orderedIds = ordered.values();
        rows = rows.map((row) =>
            included.has(row) ? (orderedIds.next().value ?? row) : row,
        );
    }
    return {
        draftSeedSlugIds: rows.map(({ draftSeedSlugId }) => draftSeedSlugId),
        seedItems: rows.map(({ content }) => content),
    };
}

export function editMappingDraftDocument({
    draftSlugId,
    document,
    edit,
    seeds,
}: {
    draftSlugId: string;
    document: unknown;
    edit: z.infer<typeof Dto.saveMappingDraftRequest>["change"];
    seeds: readonly string[];
}) {
    // Keep every field outside this edit, including linked-source pins and
    // language settings written by another editor.
    const updated = draftDocument.parse(document);
    if (edit.kind === "batch") {
        const {
            kind: _kind,
            seeds: _seeds,
            conversationTitle: _title,
            conversationBody: _body,
            ...options
        } = edit;
        Object.assign(updated, options);
    }
    if (edit.kind === "title" || edit.kind === "batch") {
        if (edit.conversationTitle !== undefined)
            updated.conversationTitle = edit.conversationTitle;
        if (edit.conversationBody !== undefined) {
            const body = normalizeOptionalHtml(
                edit.conversationBody ?? undefined,
            );
            // Escaping text can expand HTML beyond the stored draft schema.
            if (body !== undefined && body.length > MAX_BYTES_RICH_TEXT_HTML)
                throw httpErrors.badRequest("Invalid draft description");
            updated.conversationBody = body;
        }
        if (
            edit.kind === "title" &&
            edit.preModerationEnabledOverride !== undefined
        )
            updated.preModerationEnabledOverride =
                edit.preModerationEnabledOverride;
    }
    const changes =
        edit.kind === "batch"
            ? edit.seeds
            : edit.kind === "title"
              ? undefined
              : [edit];
    const current = readMappingDraftSeeds({ draftSlugId, document, seeds });
    if (!changes?.length) {
        updated.draftSeedSlugIds = current.map((seed) => seed.draftSeedSlugId);
        return updated;
    }

    // Validate the final set, so replacing or swapping text does not depend
    // on whether a removal happens to precede an addition in the batch.
    const changed = new Set(changes.map((seed) => seed.draftSeedSlugId));
    const failures = validateSeedOpinionAdditions({
        opinions: changes.flatMap((seed) =>
            seed.kind === "seedOpinion" ? [seed.content] : [],
        ),
        existingOpinions: current
            .filter((seed) => !changed.has(seed.draftSeedSlugId))
            .map((seed) => seed.content),
        mode: "opinion",
    });
    if (failures.length > 0)
        throw httpErrors.badRequest("Invalid seed opinion");
    const next = new Map(
        current.map((seed) => [seed.draftSeedSlugId, seed.content]),
    );
    for (const seed of changes) {
        if (seed.kind === "removeSeedOpinion")
            next.delete(seed.draftSeedSlugId);
        else
            next.set(
                seed.draftSeedSlugId,
                normalizeUserRichTextHtml(seed.content),
            );
    }
    if (next.size > MAX_SEED_OPINIONS_PER_SUBMISSION)
        throw httpErrors.badRequest("Cannot add draft seed");
    updated.draftSeedSlugIds = [...next.keys()];
    updated.seedOpinionList = [...next.values()];
    return updated;
}
const storedLinkedPrioritizingItems = z.array(
    z.strictObject({
        sourceVersion: z.uuid(),
        content: z.string(),
        originalContentHash: z.string(),
    }),
);
export type StoredLinkedPrioritizingItem = z.infer<
    typeof storedLinkedPrioritizingItems
>[number];
const storedQvItems = z.array(
    z.union([
        z.strictObject({ content: z.string() }),
        z
            .strictObject({
                title: z.string().optional(),
                description: z.string().optional(),
            })
            .transform(({ title, description }) => ({
                content: mergePrioritizationItemContent({
                    title: title ?? "",
                    bodyHtml: description ?? null,
                }).content,
            })),
    ]),
);
export const maxDraftDocumentBytes = 1_000_000;
// Even a version UUID alone needs 36 bytes. Fetch one beyond this bound so
// an oversized select-all fails the document check instead of being truncated.
export const draftVersionPinReadLimit =
    Math.floor(maxDraftDocumentBytes / 36) + 1;

export function splitDraftDocument(document: unknown) {
    const {
        linkedConversation,
        linkedPrioritizingItems,
        mappingSuggestions,
        ...content
    } = draftDocument.parse(document);
    return {
        content,
        mappingSuggestions:
            Dto.conversationDraft.shape.mappingSuggestions.parse(
                mappingSuggestions,
            ),
        linkedPrioritizingItems: storedLinkedPrioritizingItems
            .optional()
            .parse(linkedPrioritizingItems),
        linkedConversation: Dto.draftLinkedConversation
            .optional()
            .parse(linkedConversation),
    };
}

export function readDraftContent({
    content,
    conversationType,
}: {
    content: Record<string, unknown>;
    conversationType: DraftContent["conversationType"];
}): DraftContent {
    // Keep storage metadata in the raw document for writers that pass it
    // through, but never include it in the legacy form or publication input.
    const {
        draftSeedSlugIds: _draftSeedSlugIds,
        sourceDraftSlugId: _sourceDraftSlugId,
        communityResultsVisibility: _communityResultsVisibility,
        ...settings
    } = content;
    if (
        conversationType === "prioritizing" &&
        content.prioritizationType === "qv" &&
        content.seedStatements !== undefined
    ) {
        return Dto.conversationDraftContent.parse({
            ...settings,
            conversationType,
            seedStatements: storedQvItems.parse(content.seedStatements),
        });
    }
    return Dto.conversationDraftContent.parse({
        ...settings,
        conversationType,
    });
}

export function readDraftCommunityResultsVisibility(document: unknown) {
    return Dto.communityResultsVisibility
        .optional()
        .parse(draftDocument.parse(document).communityResultsVisibility);
}

function normalizeOptionalHtml(html: string | undefined): string | undefined {
    return html === undefined ? undefined : normalizeUserRichTextHtml(html);
}

function normalizeDraftHtml(draft: DraftContent): DraftContent {
    const body = normalizeOptionalHtml(draft.conversationBody);
    if (
        draft.conversationType === "polis" ||
        (draft.conversationType === "prioritizing" &&
            draft.prioritizationType === "comparisons")
    ) {
        return {
            ...draft,
            conversationBody: body,
            seedOpinionList: draft.seedOpinionList?.map(
                draft.conversationType === "prioritizing"
                    ? normalizePrioritizationItemHtml
                    : normalizeUserRichTextHtml,
            ),
        };
    }
    if (
        draft.conversationType === "prioritizing" &&
        draft.prioritizationType === "qv"
    ) {
        return {
            ...draft,
            conversationBody: body,
            seedStatements: draft.seedStatements?.map(({ content }) => ({
                content: normalizePrioritizationItemHtml(content),
            })),
        };
    }
    return { ...draft, conversationBody: body };
}

export function prepareDraftContent(draft: DraftContent): DraftContent {
    // An omitted source means inheritance. Reject contradictory values rather
    // than reporting a successful save that silently loses an override.
    if (
        (draft.multilingualSetting !== undefined &&
            draft.languageSettingsSource !== "conversation_override") ||
        (draft.participationMode !== undefined &&
            draft.participationModeSettingsSource !== "conversation_override")
    ) {
        throw httpErrors.badRequest(
            "Draft overrides require an explicit settings source",
        );
    }
    const cleaned = Dto.saveConversationDraftRequest.shape.content.safeParse(
        normalizeDraftHtml(draft),
    );
    if (!cleaned.success) throw httpErrors.badRequest("Invalid draft content");
    return cleaned.data;
}

export function linkedDraftContent({
    content,
    linkedConversation,
    savingSettings,
    replacedGatheringSource = false,
    discardIncompatibleSeeds = false,
    standaloneFormat,
}: {
    content: DraftContent;
    linkedConversation: DraftLinkedConversation | undefined;
    savingSettings: boolean;
    replacedGatheringSource?: boolean;
    discardIncompatibleSeeds?: boolean;
    standaloneFormat?: z.infer<
        typeof Dto.gatheringDraftChange
    >["responseFormat"];
}): DraftContent {
    if (content.conversationType === "gathering") {
        if (linkedConversation?.sourceType === "gathering") {
            const gathering = content.gathering;
            if (
                savingSettings &&
                gathering?.gatheringMode === "amend" &&
                (gathering.selectedResponses !== undefined ||
                    (gathering.sourceConversationSlugId !== undefined &&
                        gathering.sourceConversationSlugId !==
                            linkedConversation.sourceConversationSlugId))
            )
                throw httpErrors.badRequest(
                    "A linked amendment takes its whole source from the draft link",
                );
            return {
                ...content,
                gathering: {
                    gatheringMode: "amend",
                    allowNewResponses:
                        gathering?.gatheringMode === "amend"
                            ? gathering.allowNewResponses
                            : undefined,
                    responseVisibility:
                        gathering?.gatheringMode !== "amend" ||
                        (replacedGatheringSource && !savingSettings)
                            ? undefined
                            : gathering.responseVisibility,
                    seedGatheringResponses:
                        replacedGatheringSource && discardIncompatibleSeeds
                            ? undefined
                            : gathering?.seedGatheringResponses,
                },
            };
        }
        if (
            replacedGatheringSource &&
            content.gathering?.gatheringMode !== "new"
        )
            return {
                ...content,
                gathering: {
                    gatheringMode: "new",
                    responseVisibility: standaloneFormat
                        ? "facilitators"
                        : "everyone",
                    responseFormat: standaloneFormat,
                    allowNewResponses: content.gathering?.allowNewResponses,
                    seedGatheringResponses: discardIncompatibleSeeds
                        ? undefined
                        : content.gathering?.seedGatheringResponses,
                },
            };
    }
    if (
        linkedConversation?.sourceType !== "gathering" ||
        content.conversationType !== "prioritizing"
    )
        return content;
    if (content.prioritizationType === "comparisons") {
        if (savingSettings && content.allowParticipantStatements === true)
            throw httpErrors.badRequest(
                "Participants can only vote in Gathering-derived Prioritizing activities",
            );
        return { ...content, allowParticipantStatements: false };
    }
    return { ...content, prioritizationType: "qv" };
}

export function checkDraftDocument(content: Record<string, unknown>) {
    const json = JSON.stringify(content, (_key, value: unknown): unknown => {
        // PostgreSQL JSONB cannot represent NUL or lone surrogates.
        if (
            typeof value === "string" &&
            (value.includes("\u0000") || /[\uD800-\uDFFF]/u.test(value))
        ) {
            throw httpErrors.badRequest("Invalid draft content");
        }
        return value;
    });
    if (Buffer.byteLength(json) > maxDraftDocumentBytes) {
        throw httpErrors.badRequest("Draft content exceeds storage limit");
    }
}

export function parseDraftPublication({
    content: settings,
    linkedItems,
    mappingSuggestions,
    linkedConversation,
    projectSlug,
    postAsOrganization,
    projectParticipationMode,
    projectLanguageSettings,
}: {
    content: DraftContent;
    linkedItems?: StoredLinkedPrioritizingItem[];
    mappingSuggestions?: z.infer<typeof Dto.draftMappingSuggestion>[];
    linkedConversation?: DraftLinkedConversation;
    projectSlug: string;
    postAsOrganization: string | undefined;
    projectParticipationMode: ParticipationMode;
    projectLanguageSettings:
        | InheritableProjectLanguageSettingsInput
        | undefined;
}) {
    // Imported documents retain their selected order, before independently authored seeds.
    let content = settings;
    if (
        settings.conversationType === "polis" &&
        mappingSuggestions !== undefined
    )
        content = {
            ...settings,
            seedOpinionList: [
                ...mappingSuggestions
                    .filter((suggestion) => suggestion.accepted)
                    .map((suggestion) => suggestion.content),
                ...(settings.seedOpinionList ?? []),
            ],
        };
    if (
        linkedItems !== undefined &&
        settings.conversationType === "prioritizing"
    ) {
        if (settings.prioritizationType === "qv") {
            content = {
                ...settings,
                creditPricing: settings.creditPricing ?? "quadratic",
                seedStatements: [
                    ...linkedItems.map(({ content }) => ({ content })),
                    ...(settings.seedStatements ?? []),
                ],
            };
        } else if (settings.prioritizationType === "comparisons") {
            content = {
                ...settings,
                seedOpinionList: [
                    ...linkedItems.map((item) => item.content),
                    ...(settings.seedOpinionList ?? []),
                ],
            };
        }
    }
    const participationModeSettingsSource =
        content.participationModeSettingsSource ?? "project_inherited";
    const { preModerationEnabledOverride: _approval, ...publicationContent } =
        content;
    const request = {
        ...publicationContent,
        projectSlug,
        postAsOrganization,
        languageSettingsSource:
            content.languageSettingsSource ?? "project_inherited",
        multilingualSetting:
            projectLanguageSettings === undefined
                ? content.multilingualSetting
                : getManualMultilingualSettingsFromProjectLanguageSettings({
                      languageSettings: projectLanguageSettings,
                  }),
        participationModeSettingsSource,
        participationMode:
            participationModeSettingsSource === "project_inherited"
                ? projectParticipationMode
                : content.participationMode,
        isIndexed: content.isIndexed ?? true,
        seedOpinionList:
            "seedOpinionList" in content ? (content.seedOpinionList ?? []) : [],
    };
    if (
        content.conversationType === "gathering" &&
        linkedConversation?.sourceType === "gathering"
    )
        return linkedAmendmentCreation.safeParse({
            ...request,
            gathering: {
                ...content.gathering,
                gatheringMode: "linked_amend",
                sourceConversationSlugId:
                    linkedConversation.sourceConversationSlugId,
            },
        });
    return Dto.createNewConversationRequest.safeParse(request);
}
