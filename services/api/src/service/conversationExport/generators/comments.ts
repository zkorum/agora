import { and, desc, eq, isNotNull, isNull, ne, or } from "drizzle-orm";
import sanitizeHtml from "sanitize-html";
import {
    analysisSnapshotOpinionTable,
    conversationViewSnapshotTable,
    opinionTable,
    opinionContentTable,
    opinionModerationTable,
    userTable,
} from "@/shared-backend/schema.js";
import { currentOpinionSourceCondition } from "@/shared-backend/opinionEligibility.js";
import { getPrimaryDatabase } from "@/shared-backend/db.js";
import { formatDatetime } from "../utils.js";
import { buildCsvBuffer } from "./csv.js";
import type {
    CsvGenerator,
    GeneratorParams,
    CsvGeneratorResult,
} from "./base.js";
import type { ExportParticipantMap } from "./participantMap.js";

export const commentHeaders = [
    "timestamp",
    "datetime",
    "comment-id",
    "author-id",
    "agrees",
    "disagrees",
    "passes",
    "votes",
    "moderated",
    "comment_text",
    "author-name",
] as const;

interface CommentExportOpinion {
    authorId: string | undefined;
    username: string | null;
    isSeed: boolean;
    content: string;
    contentPlainText: string | null;
    createdAt: Date;
    numAgrees: number;
    numDisagrees: number;
    numPasses: number;
    moderationAction:
        | typeof opinionModerationTable.$inferSelect.moderationAction
        | null;
}

const HIDDEN_MODERATION_ACTION = "hide";
const MOVED_MODERATION_ACTION = "move";

/**
 * Strip all HTML tags from content for CSV export.
 * Converts HTML to plain text while preserving line breaks.
 */
function stripHtmlForCsv(htmlContent: string): string {
    // First pass: convert <br> and block-level tags to newlines
    let text = htmlContent
        .replace(/<br\s*\/?>/gi, "\n")
        .replace(/<\/div>/gi, "\n")
        .replace(/<\/p>/gi, "\n");

    // Second pass: strip all remaining HTML tags
    text = sanitizeHtml(text, {
        allowedTags: [],
        allowedAttributes: {},
    });

    // Clean up excessive whitespace while preserving intentional line breaks
    text = text
        .split("\n")
        .map((line) => line.trim())
        .join("\n")
        .replace(/\n{3,}/g, "\n\n") // Max 2 consecutive newlines
        .trim();

    return text;
}

export function buildCommentRows({
    opinions,
    participantMap,
}: {
    opinions: CommentExportOpinion[];
    participantMap: ExportParticipantMap;
}) {
    return opinions
        .filter(
            (opinion) => opinion.moderationAction !== HIDDEN_MODERATION_ACTION,
        )
        .map((opinion, index) => {
            const authorId =
                opinion.authorId === undefined
                    ? null
                    : participantMap.getOrCreateExportParticipantId({
                          userId: opinion.authorId,
                      });

            return {
                timestamp: Math.floor(opinion.createdAt.getTime() / 1000),
                datetime: formatDatetime(opinion.createdAt),
                "comment-id": index, // Remap comment_id to 0-based index
                "author-id": authorId, // Remap author_id to 0-based index per conversation
                agrees: opinion.numAgrees,
                disagrees: opinion.numDisagrees,
                passes: opinion.numPasses,
                votes:
                    opinion.numAgrees +
                    opinion.numDisagrees +
                    opinion.numPasses,
                moderated:
                    opinion.moderationAction === MOVED_MODERATION_ACTION
                        ? -1
                        : 0,
                comment_text:
                    opinion.contentPlainText ??
                    stripHtmlForCsv(opinion.content),
                // Seed statements are displayed without personal attribution.
                "author-name":
                    opinion.isSeed || authorId === null
                        ? null
                        : opinion.username,
            } satisfies Record<
                (typeof commentHeaders)[number],
                string | number | null
            >;
        });
}

/**
 * Generator for Sensemaker-compatible comments.csv
 */
export const commentsGenerator: CsvGenerator = {
    fileType: "comments",
    minimumAccessLevel: "public",
    async generate(params: GeneratorParams): Promise<CsvGeneratorResult> {
        const { conversationId, participantMap } = params;
        // Public downloads must observe committed deletions, moderation and name changes.
        const db = getPrimaryDatabase(params.db);

        const latestView = db
            .select({
                conversationId: conversationViewSnapshotTable.conversationId,
                analysisSnapshotId:
                    conversationViewSnapshotTable.analysisSnapshotId,
            })
            .from(conversationViewSnapshotTable)
            .where(
                and(
                    eq(
                        conversationViewSnapshotTable.conversationId,
                        conversationId,
                    ),
                    isNotNull(conversationViewSnapshotTable.activatedAt),
                ),
            )
            .orderBy(
                desc(conversationViewSnapshotTable.createdAt),
                desc(conversationViewSnapshotTable.id),
            )
            .limit(1)
            .as("latest_view");

        // Hidden opinions are moderator-only. Moved opinions stay in the
        // Sensemaker moderation history as moderated=-1.
        const opinions = db
            .select({
                conversationId: opinionTable.conversationId,
                opinionId: opinionTable.id,
                authorId: opinionTable.authorId,
                username: userTable.username,
                isSeed: opinionTable.isSeed,
                isAuthorDeleted: userTable.isDeleted,
                content: opinionContentTable.content,
                contentPlainText: opinionContentTable.contentPlainText,
                createdAt: opinionTable.createdAt,
                moderationAction: opinionModerationTable.moderationAction,
            })
            .from(opinionTable)
            .leftJoin(userTable, eq(userTable.id, opinionTable.authorId))
            .innerJoin(
                opinionContentTable,
                eq(opinionTable.currentContentId, opinionContentTable.id),
            )
            .leftJoin(
                opinionModerationTable,
                and(
                    eq(opinionTable.id, opinionModerationTable.opinionId),
                    isNull(opinionModerationTable.deletedAt),
                ),
            )
            .where(
                and(
                    eq(opinionTable.conversationId, conversationId),
                    currentOpinionSourceCondition(),
                    or(
                        isNull(opinionModerationTable.id),
                        ne(
                            opinionModerationTable.moderationAction,
                            HIDDEN_MODERATION_ACTION,
                        ),
                    ),
                ),
            )
            .as("export_opinions");

        const counts = db
            .select({
                analysisSnapshotId:
                    analysisSnapshotOpinionTable.analysisSnapshotId,
                opinionId: analysisSnapshotOpinionTable.opinionId,
                numAgrees: analysisSnapshotOpinionTable.numAgrees,
                numDisagrees: analysisSnapshotOpinionTable.numDisagrees,
                numPasses: analysisSnapshotOpinionTable.numPasses,
            })
            .from(analysisSnapshotOpinionTable)
            .as("counts");

        // Starting from the view distinguishes a valid empty export from a missing view.
        const records = await db
            .select()
            .from(latestView)
            .leftJoin(
                opinions,
                eq(opinions.conversationId, latestView.conversationId),
            )
            .leftJoin(
                counts,
                and(
                    eq(
                        counts.analysisSnapshotId,
                        latestView.analysisSnapshotId,
                    ),
                    eq(counts.opinionId, opinions.opinionId),
                ),
            )
            .orderBy(opinions.createdAt, opinions.opinionId);
        if (records.length === 0) {
            throw new Error(
                `Missing conversation view snapshot counts for conversation ${String(conversationId)}`,
            );
        }
        const opinionsWithCounts = records.flatMap(
            ({ export_opinions: opinion, counts }) => {
                if (opinion === null) return [];
                return [
                    {
                        ...opinion,
                        authorId: opinion.isAuthorDeleted
                            ? undefined
                            : opinion.authorId ?? undefined,
                        numAgrees: counts?.numAgrees ?? 0,
                        numDisagrees: counts?.numDisagrees ?? 0,
                        numPasses: counts?.numPasses ?? 0,
                    },
                ];
            },
        );

        // Generate CSV rows following Sensemaker's expected comments.csv shape.
        const rows = buildCommentRows({
            opinions: opinionsWithCounts,
            participantMap,
        });

        const csvBuffer = await buildCsvBuffer({
            headers: commentHeaders,
            rows,
            escapeFormulaFields: ["author-name", "comment_text"],
        });

        return {
            csvBuffer,
            recordCount: rows.length,
        };
    },
};
