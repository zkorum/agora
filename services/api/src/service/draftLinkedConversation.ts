import { httpErrors } from "@fastify/sensible";
import { desc, inArray } from "drizzle-orm";
import type { PostgresTransaction } from "@/shared-backend/db.js";
import {
    checkDraftDocument,
    draftVersionPinReadLimit,
    type DraftContent,
    type DraftLinkedConversation,
    type splitDraftDocument,
} from "./conversationDraftContent.js";
import { eligibleGatheringResponseVersions } from "./gatheringEligibility.js";
import { materializeLinkedPrioritizingItems } from "./draftLinkedPrioritizingItems.js";
import { eligibleMappingOpinions } from "./linkedMappingOpinions.js";
import { extractMappingSuggestions } from "./draftMappingSuggestions.js";
import type { GenerationRow } from "./gatheringToPolisGeneration.js";

function orderSelectedVersions<T extends { sourceVersion: string }>({
    selected,
    current,
    slug,
}: {
    selected: T[];
    current: (T & { contentId: number })[];
    slug: (pin: T) => string;
}) {
    const versions = new Map(current.map((pin) => [slug(pin), pin]));
    // Repeated slugs, missing/ineligible versions, or mismatched slug/version pairs
    // all invalidate the selection; never silently drop a facilitator's choice.
    return selected.map((pin) => {
        const key = slug(pin);
        const row = versions.get(key);
        if (row?.sourceVersion !== pin.sourceVersion)
            throw httpErrors.conflict(
                "The selected contributions are no longer available as requested",
            );
        versions.delete(key);
        return row;
    });
}

/** Resolve the exact eligible versions in draft order, including their internal origin IDs. */
export async function resolveCurrentVersionPins({
    tx,
    conversationId,
    selection,
}: {
    tx: PostgresTransaction;
    conversationId: number;
    selection: DraftLinkedConversation;
}) {
    if (selection.sourceType === "polis") {
        const eligible = eligibleMappingOpinions({ tx, conversationId });
        const selected = selection.selectedOpinions;
        const current = await tx
            .select({
                opinionSlugId: eligible.opinionSlugId,
                sourceVersion: eligible.sourceVersion,
                contentId: eligible.contentId,
            })
            .from(eligible)
            .where(
                inArray(
                    eligible.opinionSlugId,
                    selected.map((pin) => pin.opinionSlugId),
                ),
            );
        const pins = orderSelectedVersions({
            selected,
            current,
            slug: (pin) => pin.opinionSlugId,
        });
        return { linkedConversation: selection, pins };
    }
    const selected = selection.selectedResponses;
    const eligible = eligibleGatheringResponseVersions({
        db: tx,
        conversationId,
    });
    const current = await tx
        .select({
            responseSlugId: eligible.responseSlugId,
            sourceVersion: eligible.sourceVersion,
            contentId: eligible.contentId,
        })
        .from(eligible)
        .where(
            selected === undefined
                ? undefined
                : inArray(
                      eligible.responseSlugId,
                      selected.map((pin) => pin.responseSlugId),
                  ),
        )
        .orderBy(desc(eligible.id))
        .limit(draftVersionPinReadLimit);
    const pins =
        selected === undefined
            ? current
            : orderSelectedVersions({
                  selected,
                  current,
                  slug: (pin) => pin.responseSlugId,
              });
    const linkedConversation = {
        ...selection,
        selectedResponses:
            selected ??
            pins.map(({ responseSlugId, sourceVersion }) => ({
                responseSlugId,
                sourceVersion,
            })),
    };
    // Select-all may expand a tiny request past the JSON budget. Fail before reading answers.
    if (selected === undefined) checkDraftDocument({ linkedConversation });
    return { linkedConversation, pins };
}

export async function resolveDraftLinkedConversation({
    tx,
    conversationId,
    targetType,
    selection,
    previous,
    sourceTitle,
    targetTitle,
    generationStatus,
    generateAsynchronously,
}: {
    tx: PostgresTransaction;
    conversationId: number;
    targetType: DraftContent["conversationType"];
    selection: DraftLinkedConversation;
    previous: ReturnType<typeof splitDraftDocument> | undefined;
    sourceTitle: string;
    targetTitle: string | undefined;
    generationStatus: GenerationRow["status"] | undefined;
    generateAsynchronously: boolean;
}) {
    if (selection.sourceType === "polis" && targetType !== "prioritizing")
        throw httpErrors.badRequest("Mapping requires a Prioritizing target");
    if (targetType === "gathering" && selection.sourceType === "gathering") {
        if (selection.selectedResponses !== undefined)
            throw httpErrors.badRequest(
                "A Gathering amendment captures all eligible responses at publication",
            );
        return {
            generationAction: "retire" as const,
            linkedConversation: selection,
            linkedPrioritizingItems: undefined,
            mappingSuggestions: undefined,
        };
    }
    const { linkedConversation, pins } = await resolveCurrentVersionPins({
        tx,
        conversationId,
        selection,
    });
    if (targetType === "polis") {
        const old = previous?.linkedConversation;
        const versions = new Set(
            old?.sourceType === "gathering"
                ? old.selectedResponses?.map((pin) => pin.sourceVersion)
                : [],
        );
        const sameVersions =
            versions.size === pins.length &&
            pins.every((pin) => versions.has(pin.sourceVersion));
        const reusable =
            generationStatus !== undefined &&
            generationStatus !== "needs_refresh";
        if (
            sameVersions &&
            previous &&
            (previous.mappingSuggestions !== undefined || reusable)
        ) {
            return {
                generationAction: "keep" as const,
                linkedConversation,
                mappingSuggestions: previous.mappingSuggestions,
                linkedPrioritizingItems: undefined,
            };
        }
        // Historical pin-only drafts hydrate on ordinary saves. Use excerpts
        // for the original selection, even if AI was enabled since it was saved.
        const enqueue =
            generateAsynchronously &&
            pins.length > 0 &&
            (!sameVersions || generationStatus === "needs_refresh");
        const mappingSuggestions = enqueue
            ? undefined
            : await extractMappingSuggestions({
                  tx,
                  pins,
                  conversationId,
                  sourceTitle,
                  targetTitle,
              });
        return {
            generationAction: enqueue
                ? ("enqueue" as const)
                : ("retire" as const),
            linkedConversation,
            mappingSuggestions,
            linkedPrioritizingItems: undefined,
        };
    }
    return {
        generationAction: "retire" as const,
        linkedConversation,
        mappingSuggestions: undefined,
        linkedPrioritizingItems: await materializeLinkedPrioritizingItems({
            tx,
            conversationId,
            sourceType: selection.sourceType,
            previous: previous?.linkedPrioritizingItems ?? [],
            pins,
        }),
    };
}
