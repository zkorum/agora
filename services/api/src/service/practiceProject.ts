import { readProjectSurveyConfig } from "./survey/questions.js";
import type { PostgresTransaction } from "@/shared-backend/db.js";
import { readProjectPracticePresentation } from "./projectPage.js";
import { resolveProjectBannerGradient } from "./projectBannerGradient.js";
import { readProjectSurveyTranslations } from "./projectSurveyTranslation.js";

async function readPracticeProjectSurvey({
    db,
    projectId,
    displayLanguage,
    conversationSlugId,
}: {
    db: PostgresTransaction;
    projectId: number;
    displayLanguage: PracticePresentationOptions["displayLanguage"];
    conversationSlugId: string | undefined;
}) {
    const { survey, surveyRevision } = await readProjectSurveyConfig({db, projectId});
    if (!survey) return undefined;
    const { questions } = survey;
    const translations = await readProjectSurveyTranslations({
        db,
        projectId,
        revision: surveyRevision,
        questions,
        scope:
            conversationSlugId === undefined
                ? { kind: "project", displayLanguage }
                : { kind: "activity", conversationSlugId, displayLanguage },
    });
    return questions.map((question) => {
        const bundle = translations.get(question.id);
        return {
            prompt: bundle?.translatedPrompt ?? question.prompt,
            geography: question.geography,
            required: question.required,
            isPublicAggregateSuppressionEnabled:
                question.isPublicAggregateSuppressionEnabled,
            options: question.options.map(({ id, label, allowsText }) => ({
                label: bundle?.translatedOptions[id] ?? label,
                allowsText,
            })),
            ...(question.multiple
                ? {
                      multiple: true as const,
                      minSelections: question.minSelections,
                      maxSelections: question.maxSelections,
                  }
                : { multiple: false as const }),
        };
    });
}

export type PracticePresentationOptions = Pick<
    Parameters<typeof readProjectPracticePresentation>[0],
    "displayLanguage" | "baseImageServiceUrl" | "mediaOrigin"
>;

/** Call only after authorizing the editor in this same transaction. */
export async function readPracticeProject({
    db,
    project,
    conversationSlugId,
    presentationOptions,
    includeAttributions = true,
}: {
    db: PostgresTransaction;
    conversationSlugId: string | undefined;
    project: {
        id: number;
        title: string;
        currentContentId: number | null;
        preModerationEnabled: boolean;
        emailUpdatesEnabled: boolean;
    };
    presentationOptions: PracticePresentationOptions;
    includeAttributions?: boolean;
}) {
    const [presentation, survey] = await Promise.all([
        project.currentContentId === null
            ? {
                  title: project.title,
                  bannerImageUrl: undefined,
                  bannerGradient: resolveProjectBannerGradient({
                      projectId: project.id,
                  }),
                  attributions: [],
              }
            : readProjectPracticePresentation({
                  db,
                  projectId: project.id,
                  includeAttributions,
                  ...presentationOptions,
              }),
        readPracticeProjectSurvey({
            db,
            projectId: project.id,
            displayLanguage: presentationOptions.displayLanguage,
            conversationSlugId,
        }),
    ]);
    return {
        ...presentation,
        preModerationEnabled: project.preModerationEnabled,
        emailUpdatesEnabled: project.emailUpdatesEnabled,
        survey,
    };
}
