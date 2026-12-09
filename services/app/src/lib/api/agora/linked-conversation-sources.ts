import type { GatheringParticipantResponse } from "#lib/api/gathering-analysis.js";
import { getGatheringResponseFields } from "$logic/agora/gathering-format.js";
import {
  compatibleLinkedSource,
  type LinkedContribution,
  type LinkedConversationSource,
} from "$logic/agora/linked-conversation.js";
import {
  type PolisAnalysis,
  publishedMappingStatements,
  servedMappingSolution,
} from "$logic/agora/polis-analysis.js";
import { encodePlainText } from "$logic/agora/prioritization-item.js";

import { composeSetup } from "./compose-setup.js";
import {
  conversationSetupSchema,
  type CreatedProjectConversation,
  linkedConversationSetupSchema,
  setupPrioritizationMethod,
} from "./conversation-setup.js";
import { draftAuthoringInputs } from "./draft-authoring.js";
import { sampleMappingStatement } from "./mock/sample-gathering-activity.js";
import type {
  ProjectConversationDraft,
  ProjectWorkspaceSnapshot,
} from "./projects.js";

/** Project-local facilitator data already present in the mock workspace. */
export function projectLinkedConversationSources({
  projectSlug,
  projects,
  drafts,
  conversations,
  gatheringParticipantResponsesByConversationId,
  polisAnalysisByConversationId,
  untitled,
}: Pick<
  ProjectWorkspaceSnapshot,
  | "projects"
  | "drafts"
  | "conversations"
  | "gatheringParticipantResponsesByConversationId"
  | "polisAnalysisByConversationId"
> & {
  projectSlug: string;
  untitled: string;
}): LinkedConversationSource[] {
  const projectDrafts = drafts.filter(
    (draft) => draft.projectSlug === projectSlug,
  );
  const draftById = new Map(projectDrafts.map((draft) => [draft.id, draft]));
  const sources: LinkedConversationSource[] = projectDrafts.map(
    ({ id, conversationType, editorSettings }) => {
      const title = editorSettings?.title.trim();
      const participation = editorSettings?.participation;
      return {
        id,
        title: title?.length ? title : untitled,
        description: editorSettings?.description,
        conversationType,
        prioritizationMethod:
          participation?.kind === "prioritizing"
            ? participation.method
            : undefined,
        status: "draft",
        activitySurvey: editorSettings?.settings?.activitySurvey,
        ...(conversationType === "polis" && { noMappingGroups: true as const }),
        contributions: [],
        linkedConversation: editorSettings?.linkedConversation,
        get openable() {
          return readiness(id).openable;
        },
        get responseFormat() {
          return readiness(id).responseFormat;
        },
        get responseVisibility() {
          return (
            readiness(id).responseVisibility ??
            (participation?.kind === "gathering"
              ? participation.responseVisibility
              : undefined)
          );
        },
      };
    },
  );
  for (const conversation of conversations) {
    if (conversation.projectSlug !== projectSlug) continue;
    const analysis = polisAnalysisByConversationId?.[conversation.id];
    const source = publishedLinkedSource({
      conversation,
      participants: gatheringParticipantResponsesByConversationId?.get(
        conversation.id,
      ),
      analysis,
    });
    source.activitySurvey = conversation.settings?.activitySurvey;
    // Missing from a supplied catalog is different from not loading it at all.
    if (source.conversationType === "polis" && polisAnalysisByConversationId) {
      const solution = servedMappingSolution({
        analysis,
        preferred: conversation.settings?.preferredOpinionGroupCount,
      });
      if (solution) source.mappingSolution = solution;
      else source.noMappingGroups = true;
    }
    sources.push(source);
  }
  const byId = new Map(sources.map((source) => [source.id, source]));
  type Readiness = Pick<
    LinkedConversationSource,
    "responseFormat" | "responseVisibility"
  > & { openable: boolean };
  const resolved = new Map<string, Readiness>();
  const blocked: Readiness = { openable: false };
  const ready: Readiness = { openable: true };
  const project = projects.find((row) => row.projectSlug === projectSlug);
  // Resolve only the source actually being opened/inspected. No draft setup
  // or published contributions need parsing just to render the project list.
  function readiness(id: string): Readiness {
    const pending: {
      draft: ProjectConversationDraft;
      parent: LinkedConversationSource | undefined;
    }[] = [];
    let currentId = id;
    for (;;) {
      const cached = resolved.get(currentId);
      if (cached) {
        if (!cached.openable || !pending.length) return cached;
        break;
      }
      const draft = draftById.get(currentId);
      // Published sources use frozen content even if an earlier draft changes.
      if (!draft) break;
      // Mark the current path blocked until validated, including on cycles.
      resolved.set(currentId, blocked);
      const link = draft.editorSettings?.linkedConversation;
      const parent = link && byId.get(link.sourceId);
      pending.push({ draft, parent });
      if (!link) break;
      if (
        !parent ||
        !compatibleLinkedSource({
          sourceType: parent.conversationType,
          targetType: draft.conversationType,
        })
      )
        return blocked;
      currentId = parent.id;
    }
    let result = ready;
    for (const { draft, parent } of pending.reverse()) {
      result = draftReadiness({ draft, parent });
      if (!result.openable) return result;
      resolved.set(draft.id, result);
    }
    return result;
  }
  function draftReadiness({
    draft,
    parent,
  }: {
    draft: ProjectConversationDraft;
    parent: LinkedConversationSource | undefined;
  }): Readiness {
    const { settings, content } = draftAuthoringInputs(draft);
    if (
      settings.settings?.emailUpdates === "ask" &&
      project?.contact?.email === undefined
    )
      return blocked;
    const composed = composeSetup({
      settings,
      content,
      linkedSource: parent,
    });
    const parsed = (
      parent ? linkedConversationSetupSchema : conversationSetupSchema
    ).safeParse(composed);
    if (!parsed.success) return blocked;
    if (parsed.data.conversationType === "gathering")
      return {
        openable: true,
        responseFormat: parsed.data.responseFormat,
        responseVisibility: parsed.data.responseVisibility,
      };
    return ready;
  }
  return sources;
}

interface PublishedSourceInput {
  conversation: CreatedProjectConversation;
  participants?: readonly GatheringParticipantResponse[];
  analysis?: PolisAnalysis;
}

export function publishedLinkedSource(
  input: PublishedSourceInput,
): LinkedConversationSource {
  const { id, setup, status, linkedConversation, linkedSourceAtPublish } =
    input.conversation;
  let contributions: LinkedContribution[] | undefined;
  return {
    id,
    title: setup.title,
    description: setup.description,
    sourceLanguageCode: input.conversation.sourceLanguageCode,
    sampleMappingStatement:
      setup.conversationType === "gathering"
        ? sampleMappingStatement
        : undefined,
    conversationType: setup.conversationType,
    prioritizationMethod: setupPrioritizationMethod(setup),
    status,
    allowNewResponses:
      setup.conversationType === "gathering"
        ? setup.allowNewResponses
        : undefined,
    linkedConversation,
    linkedSourceAtPublish,
    responseFormat:
      setup.conversationType === "gathering" ? setup.responseFormat : undefined,
    responseVisibility:
      setup.conversationType === "gathering"
        ? setup.responseVisibility
        : undefined,
    // Cards and dependency checks need only metadata. Materialize rich text on demand.
    get contributions() {
      return (contributions ??= linkedContributions(input));
    },
  };
}

function linkedContributions({
  conversation,
  participants = conversation.copiedParticipantResponses ?? [],
  analysis,
}: PublishedSourceInput): LinkedContribution[] {
  const { setup, seedIds } = conversation;
  if (setup.conversationType === "gathering") {
    const rows = [
      ...participants.map((row) => ({
        id: row.responseSlugId,
        answers: row.answers,
        isSeed: false,
      })),
      ...setup.seedGatheringResponses.map((answers, index) => ({
        id: seedIds[index],
        answers,
        isSeed: true,
      })),
    ];
    return rows.map((row) => {
      const answers = row.answers.map((answer) => ({ ...answer }));
      let html: string | undefined;
      return {
        id: row.id,
        isSeed: row.isSeed,
        answers,
        // The Mapping picker reads plain answers. Only rich-text consumers
        // need the formatted document (and its HTML escaping).
        get content() {
          return (html ??= getGatheringResponseFields({
            responseFormat: setup.responseFormat,
            answers,
          })
            .map(
              ({ label, value }) =>
                `<p><strong>${encodePlainText(label)}</strong></p><p>${encodePlainText(value)}</p>`,
            )
            .join(""));
        },
      };
    });
  } else if (setup.conversationType === "polis") {
    const candidate =
      analysis?.current.candidates.find(
        (item) =>
          item.count === conversation.settings?.preferredOpinionGroupCount,
      ) ?? analysis?.current.candidates[0];
    const order = new Map(
      candidate?.outcomes.approved.qualifiedOpinionIds.map(
        (opinionId, index) => [opinionId, index],
      ),
    );
    return publishedMappingStatements({
      statements: setup.seedOpinions.map((content, index) => ({
        id: seedIds[index],
        content,
      })),
      opinions: analysis?.current.opinions,
      linkedGathering:
        conversation.linkedSourceAtPublish?.conversationType === "gathering",
    })
      .map(({ id, content }) => ({ id, content: encodePlainText(content) }))
      .sort(
        (a, b) =>
          (order.get(a.id) ?? Number.MAX_SAFE_INTEGER) -
          (order.get(b.id) ?? Number.MAX_SAFE_INTEGER),
      );
  }
  return [];
}
