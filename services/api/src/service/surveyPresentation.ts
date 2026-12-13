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
    SurveyQuestionContentVariant,
    SurveyQuestionResultDisplayContent,
} from "@/shared/types/zod.js";
import { fetchCurrentSurveyQuestionSources } from "./contentTranslation.js";
import { buildLocalizedSurveyQuestionContent } from "./contentTranslationContent.js";
import { toSurveyQuestionDisplayContent } from "./conversationContent.js";
import { toParticipantOnboardingSurvey } from "./conversationOnboarding.js";
import type { ContentDisplayPreferences } from "./displayContent.js";
import { hasConversationCapabilityBySlug } from "./organizationAuthorization.js";
import {
    fetchSurveyAggregatedResults,
    fetchSurveyConfig,
    fetchSurveyForm,
} from "./survey.js";
import { buildSurveyQuestionResponses } from "./surveyQuestionTranslation.js";

interface SurveyRead {
    conversationSlugId: string;
    personalizationUserId: string | undefined;
    headerDisplayLanguage: SupportedDisplayLanguageCodes;
}

// Translations are read after the form snapshot. An edit between reads must
// never pair a new prompt or reordered options with the previous answers.
function matchesFormQuestion({
    source,
    question,
}: {
    source: SurveyQuestionContentVariant;
    question: SurveyQuestionContentVariant;
}): boolean {
    return (
        source.questionText === question.questionText &&
        source.options.length === question.options.length &&
        source.options.every(
            (option, index) =>
                option.optionSlugId === question.options[index]?.optionSlugId &&
                option.optionText === question.options[index]?.optionText,
        )
    );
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
        const targetLanguageCode = preferences.targetLanguage;
        const localized = preferences.translationAllowed
            ? await buildSurveyQuestionResponses({
                  db: reader,
                  sources,
                  targetLanguageCode,
                  requestMode: "read_existing",
              })
            : sources.map((source) =>
                  buildLocalizedSurveyQuestionContent({
                      source,
                      targetLanguageCode,
                      translation: undefined,
                      missingTranslationStatus: "not_requested",
                  }),
              );
        return localized.flatMap(({ subject, content }) => {
            const sourceContent = content.variants.original;
            if (!sourceContent) return [];
            return [
                {
                    questionSlugId: subject.questionSlugId,
                    sourceContent,
                    displayContent: toSurveyQuestionDisplayContent({
                        content,
                        ...preferences,
                    }),
                },
            ];
        });
    }

    async function readForm(
        input: SurveyRead,
    ): Promise<SurveyFormFetchResponse> {
        const { conversationSlugId, personalizationUserId } = input;
        const { projectSourceVersion, projectTranslations, ...form } =
            await fetchSurveyForm({
                db,
                conversationSlugId,
                participantId: personalizationUserId,
                headerDisplayLanguage: input.headerDisplayLanguage,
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
            if (question.scope === "project" && projectSourceVersion) {
                const bundle = projectTranslations?.get(
                    question.questionSlugId,
                );
                questions.push({
                    ...question,
                    displayContent: {
                        status: "available",
                        mode:
                            bundle?.sourceKind === "machine"
                                ? "translated"
                                : "original",
                        sourceVersion: projectSourceVersion,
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
                !content ||
                !matchesFormQuestion({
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
        ...input
    }: SurveyRead & { deviceStatus: DeviceLoginStatusExtended }) {
        return await toParticipantOnboardingSurvey({
            db,
            deviceStatus,
            userId: input.personalizationUserId,
            conversationSlugId: input.conversationSlugId,
            form: await readForm(input),
        });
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
        const [results, config] = await Promise.all([
            fetchSurveyAggregatedResults({
                db,
                conversationSlugId,
                analysisView,
                checkpointViewSnapshotId,
                accessLevel: canViewRestricted ? "owner" : "public",
                displayLanguage: preferences.displayLanguage,
            }),
            fetchSurveyConfig({ db, conversationSlugId }),
        ]);
        const questionDisplayContents = config
            ? await readQuestionDisplayContents({
                  conversationSlugId,
                  questions: config.questions,
                  preferences,
              })
            : [];
        return { ...results, questionDisplayContents };
    }

    return { readForm, readOnboardingSurvey, readAggregatedResults };
}
