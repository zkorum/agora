import { and, eq, inArray, isNull } from "drizzle-orm";
import type { ReplicaDatabase } from "@/shared-backend/db.js";
import {
    contentTranslationWorkTable as work,
    projectTable as project,
    projectContentTable as content,
    projectContentTranslationTable as variant,
    projectTranslationTargetLanguageTable as target,
} from "@/shared-backend/schema.js";
import type {
    SupportedDisplayLanguageCodes,
    SupportedSpokenLanguageCodes,
} from "@/shared/languages.js";
import { selectProjectContentTranslation } from "./projectPage.js";
import { buildTranslationMetadata } from "./contentTranslationContent.js";
import { toStandardDisplayedContent } from "./displayContent.js";
import {
    projectTranslationRevision,
    readingTranslationControl,
} from "./readingTranslation.js";

// The caller authorizes the project IDs in the same snapshot. Fetch all card
// variants in one query, including the state of work already in progress.
export async function readProjectReadingSummaries({
    db,
    projectIds,
    displayLanguage,
    spokenLanguages = [],
}: {
    db: ReplicaDatabase;
    projectIds: number[];
    displayLanguage: SupportedDisplayLanguageCodes;
    spokenLanguages?: SupportedSpokenLanguageCodes[];
}) {
    interface Summary {
        title: string;
        description?: string;
        translation?: ReturnType<
            typeof readingTranslationControl<{
                title: string;
                bodyPlainText?: string;
            }>
        >;
    }
    const summaries = new Map<number, Summary>();
    if (projectIds.length === 0) return summaries;
    const rows = await db
        .select({
            id: project.id,
            dynamicTranslationEnabled: project.dynamicTranslationEnabled,
            publicId: content.publicId,
            title: content.title,
            subtitle: content.subtitle,
            body: content.body,
            bodyPlainText: content.bodyPlainText,
            sourceLanguageCode: content.sourceLanguageCode,
            sourceRawLanguageCode: content.sourceRawLanguageCode,
            sourceLanguageProvider: content.sourceLanguageProvider,
            sourceLanguageConfidence: content.sourceLanguageConfidence,
            configured: target.languageCode,
            workStatus: work.status,
            variant: {
                sourceKind: variant.sourceKind,
                languageCode: variant.displayLanguageCode,
                sourceLanguageCode: variant.sourceLanguageCode,
                title: variant.translatedTitle,
                bodyPlainText: variant.translatedBodyPlainText,
            },
        })
        .from(project)
        .innerJoin(
            content,
            and(
                eq(content.id, project.currentContentId),
                isNull(content.deletedAt),
            ),
        )
        .leftJoin(
            variant,
            and(
                eq(variant.projectContentId, content.id),
                eq(variant.displayLanguageCode, displayLanguage),
                isNull(variant.deletedAt),
            ),
        )
        .leftJoin(
            target,
            and(
                eq(target.projectId, project.id),
                eq(target.languageCode, displayLanguage),
                isNull(target.deletedAt),
            ),
        )
        .leftJoin(
            work,
            and(
                eq(work.projectContentId, content.id),
                eq(work.displayLanguageCode, displayLanguage),
                eq(work.sourceKind, "project"),
            ),
        )
        .where(and(inArray(project.id, projectIds), isNull(project.deletedAt)));
    for (const row of rows) {
        const selection = selectProjectContentTranslation({
            project: row,
            translationRows: row.variant ? [row.variant] : [],
            additionalLanguageCodes: row.configured ? [row.configured] : [],
            effectiveLanguageCode: displayLanguage,
        });
        if (selection.kind !== "machine") {
            const text = selection.row ?? row;
            summaries.set(row.id, {
                title: text.title,
                description: text.bodyPlainText ?? undefined,
            });
            continue;
        }
        const original = {
            title: row.title,
            bodyPlainText: row.bodyPlainText ?? undefined,
        };
        const translated = selection.row && {
            title: selection.row.title,
            bodyPlainText: selection.row.bodyPlainText ?? undefined,
        };
        const status = translated
            ? "completed"
            : row.workStatus === "completed" || row.workStatus === null
              ? "not_requested"
              : row.workStatus;
        const display = toStandardDisplayedContent({
            preferences: {
                displayLanguage,
                spokenLanguages,
                translationAllowed: true,
            },
            content: {
                kind: "translatable",
                sourceVersion: row.publicId,
                translation: buildTranslationMetadata({
                    sourceMetadata: row,
                    targetLanguageCode: displayLanguage,
                    status,
                }),
                variants: { original, translated },
            },
        });
        if (display.status !== "available")
            throw new Error("Missing original project summary");
        summaries.set(row.id, {
            title: display.content.title,
            description: display.content.bodyPlainText,
            translation: readingTranslationControl({
                display,
                sourceVersion: projectTranslationRevision(row),
                alternate:
                    display.mode === "translated" ? original : translated,
            }),
        });
    }
    return summaries;
}
