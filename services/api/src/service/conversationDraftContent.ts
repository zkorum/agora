import { httpErrors } from "@fastify/sensible";
import { z } from "zod";
import {
    normalizeUserRichTextHtml,
    normalizePrioritizationItemHtml,
} from "@/shared/richTextHtml.js";
import { mergePrioritizationItemContent } from "@/shared/prioritizationItemContent.js";
import type { ParticipationMode } from "@/shared/participationMode.js";
import { Dto } from "@/shared/types/dto.js";
import { gatheringCreation, gatheringVisibility } from "@/shared/gathering.js";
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
    if (
        conversationType === "prioritizing" &&
        content.prioritizationType === "qv" &&
        content.seedStatements !== undefined
    ) {
        return Dto.conversationDraftContent.parse({
            ...content,
            conversationType,
            seedStatements: storedQvItems.parse(content.seedStatements),
        });
    }
    return Dto.conversationDraftContent.parse({ ...content, conversationType });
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
}: {
    content: DraftContent;
    linkedConversation: DraftLinkedConversation | undefined;
    savingSettings: boolean;
    replacedGatheringSource?: boolean;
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
                    seedGatheringResponses: gathering?.seedGatheringResponses,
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
                    seedGatheringResponses:
                        content.gathering?.seedGatheringResponses,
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
    const request = {
        ...content,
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
