import { createHash } from "node:crypto";
import { and, desc, eq, lt } from "drizzle-orm";
import type { PostgresJsDatabase } from "drizzle-orm/postgres-js";
import type { z } from "zod";
import {
    gatheringResponseTable as response,
    userTable,
} from "@/shared-backend/schema.js";
import type { Dto } from "@/shared/types/dto.js";
import { GATHERING_RESPONSE_PAGE_SIZE as pageSize } from "@/shared/gatheringLimits.js";
import { resolveConversationTranslationDisplayPreferences } from "./conversationTranslationDisplay.js";
import {
    originalContentDisplayRequest,
    type ContentDisplayPreferences,
    type ContentDisplayRequest,
} from "./displayContent.js";
import {
    publicGatheringResponseCondition,
    readGatheringCollection,
} from "./gatheringAccess.js";
import { readGatheringTranslations } from "./gatheringTranslationDisplay.js";

type WindowRow = Pick<
    typeof response.$inferSelect,
    "id" | "slugId" | "isSeed" | "currentContentId" | "baselineContentId"
> & { authorUsername: string | null };

export function publicGatheringPageVersion({
    rows,
    accessibleCount,
    preferences,
    translations,
}: {
    rows: readonly WindowRow[];
    accessibleCount: number;
    preferences: ContentDisplayPreferences;
    translations: Awaited<ReturnType<typeof readGatheringTranslations>>;
}) {
    // Content versions are immutable. Translations and author names can change
    // without a new content version, including on an amendment's baseline.
    function version(contentId: number | null) {
        if (contentId === null) return null;
        const answers = translations.answersByContentId.get(contentId);
        return [
            contentId,
            translations.responseWork.get(contentId),
            answers?.toSorted((a, b) => a.fieldId.localeCompare(b.fieldId)),
        ];
    }
    const hash = createHash("sha256").update(
        JSON.stringify([accessibleCount, preferences]),
    );
    for (const row of rows) {
        hash.update(
            JSON.stringify([
                row.id,
                row.slugId,
                row.isSeed,
                row.authorUsername,
                version(row.currentContentId),
                version(row.baselineContentId),
            ]),
        );
    }
    return hash.digest("base64url");
}

export async function checkPublicGatheringWindow({
    db,
    conversationSlugId,
    pageVersions,
    displayPreferences,
}: z.infer<typeof Dto.publicGatheringWindowRequest> & {
    db: PostgresJsDatabase;
    displayPreferences: ContentDisplayRequest;
}): Promise<z.infer<typeof Dto.publicGatheringWindowResponse>> {
    return await readGatheringCollection({
        db,
        conversationSlugId,
        didWrite: undefined,
        read: async ({ tx, conversation }) => {
            const visible = publicGatheringResponseCondition({
                tx,
                conversation,
            });
            if (!visible) return { status: "restricted" };
            const accessibleCount = await tx.$count(response, visible);
            if (accessibleCount === 0) return { status: "restricted" };
            if (pageVersions.length > Math.ceil(accessibleCount / pageSize))
                return { status: "changed" };
            const preferences =
                await resolveConversationTranslationDisplayPreferences({
                    tx,
                    conversationSlugId,
                    request:
                        conversation.config.responseVisibility === "everyone"
                            ? displayPreferences
                            : originalContentDisplayRequest,
                });
            let beforeId: number | undefined;
            const batchPages = 10;
            for (
                let start = 0;
                start < pageVersions.length;
                start += batchPages
            ) {
                const expected = pageVersions.slice(start, start + batchPages);
                const rows = await tx
                    .select({
                        id: response.id,
                        slugId: response.slugId,
                        isSeed: response.isSeed,
                        currentContentId: response.currentContentId,
                        baselineContentId: response.baselineContentId,
                        authorUsername: userTable.username,
                    })
                    .from(response)
                    .leftJoin(userTable, eq(userTable.id, response.authorId))
                    .where(
                        and(
                            visible,
                            beforeId === undefined
                                ? undefined
                                : lt(response.id, beforeId),
                        ),
                    )
                    .orderBy(desc(response.id))
                    .limit(expected.length * pageSize);
                const translations = await readGatheringTranslations({
                    tx,
                    preferences,
                    contentIds: rows.flatMap((row) =>
                        [row.currentContentId, row.baselineContentId].filter(
                            (id) => id !== null,
                        ),
                    ),
                });
                for (const [index, known] of expected.entries()) {
                    const offset = index * pageSize;
                    const actual = publicGatheringPageVersion({
                        rows: rows.slice(offset, offset + pageSize),
                        accessibleCount,
                        preferences,
                        translations,
                    });
                    if (actual !== known) return { status: "changed" };
                }
                beforeId = rows.at(-1)?.id;
            }
            return { status: "current" };
        },
    });
}
