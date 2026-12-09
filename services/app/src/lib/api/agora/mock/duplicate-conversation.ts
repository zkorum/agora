import type { LinkedConversationSource } from "$logic/agora/linked-conversation.js";

import { duplicateConversationTitle } from "../../../../../../shared/src/duplicateConversationTitle.js";
import type { SupportedDisplayLanguageCodes } from "../../../../../../shared/src/languages.js";
import type { ProjectSurvey } from "../../../../../../shared/src/projectSurvey.js";
import type { CreatedProjectConversation } from "../conversation-setup.js";
import {
  draftAuthoringInputs,
  editorContent,
  editorSettingsFromConversation,
} from "../draft-authoring.js";
import {
  type ProjectConversationDraft,
  projectConversationDraftSchema,
} from "../projects.js";

function freshSurvey({
  survey,
  newId,
}: {
  survey: ProjectSurvey;
  newId: () => string;
}): ProjectSurvey {
  return {
    questions: survey.questions.map(
      ({
        semanticVersion: _version,
        promptSemanticVersion: _promptVersion,
        ...question
      }) => ({
        ...question,
        id: newId(),
        options: question.options.map(({ label }) => ({ id: newId(), label })),
      }),
    ),
  };
}

/** Project only editor-owned data. Linked selections, participant responses,
 * bylines, moderation, tallies and report frames aren't draft inputs. */
export function duplicateConversationDraft({
  source,
  amendmentSource,
  displayLanguage,
  createdAt,
  newId,
}: {
  source: ProjectConversationDraft | CreatedProjectConversation;
  amendmentSource?: Pick<
    LinkedConversationSource,
    "responseFormat" | "responseVisibility"
  >;
  displayLanguage: SupportedDisplayLanguageCodes;
  createdAt: string;
  newId: () => string;
}): ProjectConversationDraft {
  const { settings, content } =
    "setup" in source
      ? {
          settings: editorSettingsFromConversation(source),
          content: editorContent({
            source: source.setup,
            seedIds: source.seedIds,
          }),
        }
      : draftAuthoringInputs(source);
  const { participation, settings: overrides } = settings;
  const title = duplicateConversationTitle({
    title:
      "setup" in source ? source.setup.title : source.editorSettings?.title,
    displayLanguage,
  });
  const id = newId();
  const activitySurvey =
    overrides?.activitySurvey &&
    freshSurvey({ survey: overrides.activitySurvey, newId });
  const copiedQuestions = new Map(
    overrides?.activitySurvey?.questions.map((question, index) => [
      question.id,
      { original: question, copy: activitySurvey?.questions[index] },
    ]),
  );
  // Activity survey IDs belong to the new draft, while project survey questions
  // and same-project Mappings keep their identities. Never copy a result run.
  const copiedParticipation = (() => {
    if (participation.kind !== "prioritizing" || !participation.rankingConfig)
      return participation;
    const config = participation.rankingConfig;
    let defaultOptionId = "raw";
    const options = config.options.flatMap((option) => {
      const sources = option.sources.flatMap(
        (source): typeof option.sources => {
          if (source.kind !== "activitySurvey") return [source];
          const pair = copiedQuestions.get(source.questionId);
          return pair?.copy &&
            !pair.original.multiple &&
            (pair.original.semanticVersion ?? 1) === source.version
            ? [{ ...source, questionId: pair.copy.id, version: 1 }]
            : [];
        },
      );
      if (sources.length !== option.sources.length) return [];
      const id = newId();
      if (option.id === config.defaultOptionId) defaultOptionId = id;
      return [{ ...option, id, sources }];
    });
    return {
      ...participation,
      rankingConfig: { enabled: config.enabled, options, defaultOptionId },
    };
  })();
  const fieldIds = new Map<string, string>();
  function freshFieldId(previous: string) {
    const mapped = fieldIds.get(previous) ?? newId();
    fieldIds.set(previous, mapped);
    return mapped;
  }
  return projectConversationDraftSchema.parse({
    id,
    createdAt,
    projectSlug: source.projectSlug,
    conversationType: participation.kind,
    editorSettings: {
      title,
      description: settings.description,
      participation:
        participation.kind === "gathering" &&
        participation.gatheringMode === "amend"
          ? {
              ...participation,
              gatheringMode: "new",
              allowNewResponses: true,
              responseVisibility:
                amendmentSource?.responseVisibility === "facilitators"
                  ? "facilitators"
                  : participation.responseVisibility,
            }
          : copiedParticipation,
      settings: activitySurvey ? { ...overrides, activitySurvey } : overrides,
    },
    authoringContent: {
      statements: content.statements.map(({ content }) => ({
        id: newId(),
        content,
      })),
      format: (amendmentSource?.responseFormat ?? content.format).map(
        (field) => ({ ...field, fieldId: freshFieldId(field.fieldId) }),
      ),
      responses: content.responses.map(({ answers }) => ({
        id: newId(),
        answers: answers.map((answer) => ({
          ...answer,
          fieldId: freshFieldId(answer.fieldId),
        })),
      })),
    },
  });
}
