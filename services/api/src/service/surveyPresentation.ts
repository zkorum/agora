import { eq } from "drizzle-orm";
import type { PostgresJsDatabase } from "drizzle-orm/postgres-js";
import { getPrimaryDatabase } from "@/shared-backend/db.js";
import { conversationTable } from "@/shared-backend/schema.js";
import type { SupportedDisplayLanguageCodes } from "@/shared/languages.js";
import type {
    SurveyFormFetchResponse,
    SurveyResultsAggregatedRequest,
    SurveyResultsAggregatedResponse,
} from "@/shared/types/dto.js";
import type {
    DeviceLoginStatusExtended,
    SurveyQuestionResultDisplayContent,
} from "@/shared/types/zod.js";
import { fetchCurrentSurveyQuestionSources } from "./contentTranslation.js";
import { toParticipantOnboardingSurvey } from "./conversationOnboarding.js";
import type { ContentDisplayPreferences } from "./displayContent.js";
import { hasConversationCapabilityBySlug } from "./organizationAuthorization.js";
import { fetchSurveyAggregatedResults, fetchSurveyForm } from "./survey.js";
import { legacySurveyRevision } from "./surveyParticipation.js";
import {
    capturedActivityQuestions,
    matchesCapturedQuestion,
    surveyQuestionReadings,
} from "./surveyQuestionTranslation.js";

interface SurveyRead {
    conversationSlugId: string;
    scopedRevision?: boolean;
    personalizationUserId: string | undefined;
    headerDisplayLanguage: SupportedDisplayLanguageCodes;
    displayLanguageSource?: "account" | "request";
}

export function createSurveyPresentationService({
    db,
    resolvePreferences,
}: {
    db: PostgresJsDatabase;
    resolvePreferences: (
        input: SurveyRead,
    ) => Promise<ContentDisplayPreferences>;
}) {
    async function readQuestionDisplayContents({
        conversationSlugId,
        questions,
        preferences,
    }: {
        conversationSlugId: string;
        questions: readonly { questionSlugId?: string }[];
        preferences: ContentDisplayPreferences;
    }): Promise<SurveyQuestionResultDisplayContent[]> {
        const slugs = questions
            .map((question) => question.questionSlugId)
            .filter((slug) => slug !== undefined);
        if (slugs.length === 0) return [];
        // The form comes from the primary. Replica lag here could invalidate a
        // newly edited form or show work for a previous revision.
        const reader = getPrimaryDatabase(db);
        const conversations = await reader
            .select({ id: conversationTable.id })
            .from(conversationTable)
            .where(eq(conversationTable.slugId, conversationSlugId));
        const conversation = conversations.at(0);
        if (!conversation) return [];
        const current = await fetchCurrentSurveyQuestionSources({
            db: reader,
            conversationId: conversation.id,
            conversationSlugId,
        });
        const bySlug = new Map(
            current.map((source) => [source.questionSlugId, source]),
        );
        const sources = slugs
            .map((slug) => bySlug.get(slug))
            .filter((source) => source !== undefined);
        return await surveyQuestionReadings({
            db: reader,
            sources,
            preferences,
        });
    }

    async function readForm(
        input: SurveyRead,
    ): Promise<SurveyFormFetchResponse> {
        const { conversationSlugId, personalizationUserId } = input;
        const { projectTranslations, ...form } = await fetchSurveyForm({
            db,
            scopedRevision: input.scopedRevision,
            conversationSlugId,
            participantId: personalizationUserId,
            headerDisplayLanguage: input.headerDisplayLanguage,
            displayLanguageSource: input.displayLanguageSource,
        });
        const activityQuestions = form.questions.filter(
            (question) => question.scope === "activity",
        );
        const contents = activityQuestions.length
            ? await readQuestionDisplayContents({
                  conversationSlugId,
                  questions: activityQuestions,
                  preferences: await resolvePreferences(input),
              })
            : [];
        const bySlug = new Map(
            contents.map((item) => [item.questionSlugId, item]),
        );
        const questions: Extract<
            SurveyFormFetchResponse,
            { success: true }
        >["questions"] = [];
        for (const question of form.questions) {
            if (question.scope === "project") {
                const { bundle, sourceVersion } =
                    projectTranslations?.get(question.questionSlugId) ?? {};
                if (!sourceVersion) throw new Error("Missing survey content");
                questions.push({
                    ...question,
                    displayContent: {
                        status: "available",
                        mode: bundle ? "translated" : "original",
                        sourceVersion,
                        translationControl: null,
                        content: {
                            questionText:
                                bundle?.translatedPrompt ??
                                question.questionText,
                            options: question.options.map(
                                ({ optionSlugId, optionText }) => ({
                                    optionSlugId,
                                    optionText:
                                        bundle?.translatedOptions[
                                            optionSlugId
                                        ] ?? optionText,
                                }),
                            ),
                        },
                    },
                });
                continue;
            }
            const content = bySlug.get(question.questionSlugId);
            if (
                question.constraints.geography?.resolved &&
                content?.displayContent.status === "available"
            ) {
                questions.push({
                    ...question,
                    displayContent: {
                        ...content.displayContent,
                        content: {
                            questionText:
                                content.displayContent.content.questionText,
                            options: question.options.map(
                                ({ optionSlugId, optionText }) => ({
                                    optionSlugId,
                                    optionText,
                                }),
                            ),
                        },
                    },
                });
                continue;
            }
            if (
                !content ||
                !matchesCapturedQuestion({
                    source: content.sourceContent,
                    question,
                })
            ) {
                return { success: false, reason: "content_not_found" };
            }
            questions.push({
                ...question,
                displayContent: content.displayContent,
            });
        }
        return { ...form, questions };
    }

    async function readOnboardingSurvey({
        deviceStatus,
        scopedRevision,
        ...input
    }: SurveyRead & { deviceStatus: DeviceLoginStatusExtended }) {
        const result = await toParticipantOnboardingSurvey({
            db,
            deviceStatus,
            userId: input.personalizationUserId,
            conversationSlugId: input.conversationSlugId,
            form: await readForm({ ...input, scopedRevision: true }),
        });
        return result.success && !scopedRevision
            ? {
                  ...result,
                  currentRevision: legacySurveyRevision(result.currentRevision),
              }
            : result;
    }

    async function readAggregatedResults({
        analysisView,
        checkpointViewSnapshotId,
        ...input
    }: SurveyRead &
        SurveyResultsAggregatedRequest): Promise<SurveyResultsAggregatedResponse> {
        const { conversationSlugId, personalizationUserId } = input;
        const preferences = await resolvePreferences(input);
        const canViewRestricted = await hasConversationCapabilityBySlug({
            db,
            conversationSlugId,
            userId: personalizationUserId,
            capability: "conversation_view_restricted_survey",
        });
        const results = await fetchSurveyAggregatedResults({
            db,
            conversationSlugId,
            analysisView,
            checkpointViewSnapshotId,
            accessLevel: canViewRestricted ? "owner" : "public",
            displayLanguage: preferences.displayLanguage,
        });
        const captured = capturedActivityQuestions(
            results.fullRows ?? results.suppressedRows,
        );
        const readings = await readQuestionDisplayContents({
            conversationSlugId,
            questions: Array.from(captured.keys(), (questionSlugId) => ({
                questionSlugId,
            })),
            preferences,
        });
        return {
            ...results,
            questionDisplayContents: [
                ...(results.questionDisplayContents ?? []),
                ...readings.filter(({ questionSlugId, sourceContent }) =>
                    matchesCapturedQuestion({
                        source: sourceContent,
                        question: captured.get(questionSlugId),
                    }),
                ),
            ],
        };
    }

    return { readForm, readOnboardingSurvey, readAggregatedResults };
}
