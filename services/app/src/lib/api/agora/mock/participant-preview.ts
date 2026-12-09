import { z } from "zod";

import type { GatheringParticipantResponse } from "#lib/api/gathering-analysis.js";

import {
  type CreatedProjectConversation,
  createdProjectConversationSchema,
  selectPublicComparisonItemAuthors,
} from "../conversation-setup.js";
import {
  hasPublicGatheringResponses,
  type ParticipantConversationCard,
  participantInvitationSchema,
  type ParticipantProject,
  participantProjectSchema,
} from "../participant-project.js";
import { samplePolisAnalysis } from "./sample-polis-analysis.js";
import {
  legacySampleQvActivity,
  sampleComparisonBylineRestorer,
  withLegacyComparisonSurvey,
} from "./sample-prioritization-activities.js";

const storageKey = "agora:mock-participant-preview:v1";
export function clearPreview(storage: Storage) {
  storage.removeItem(storageKey);
}
const hashPrefix = "#participant-preview=";
const previewSchema = z
  .strictObject({
    version: z.union([z.literal(2), z.literal(3), z.literal(4)]).optional(),
    project: participantProjectSchema,
    conversations: z.array(
      z.union([participantInvitationSchema, createdProjectConversationSchema]),
    ),
    sampleAnalysisIds: z.array(z.uuid()),
  })
  .refine(({ project, conversations, sampleAnalysisIds }) => {
    const rows = new Map(conversations.map((row) => [row.id, row]));
    return (
      rows.size === conversations.length &&
      conversations.every((row) => row.projectSlug === project.projectSlug) &&
      sampleAnalysisIds.every(
        (id) => rows.get(id)?.setup.conversationType === "polis",
      )
    );
  })
  .transform((preview) => {
    if (preview.version === 4) return preview;
    const legacyQv = legacySampleQvActivity({
      projectSlug: preview.project.projectSlug,
      conversations: preview.conversations.filter((row) => "seedIds" in row),
    });
    // Unversioned previews predate comparison bylines. An absent byline in
    // a current preview is intentional and must survive sharing and reload.
    const restoreBylines = sampleComparisonBylineRestorer({
      projectSlug: preview.project.projectSlug,
      conversations: preview.conversations,
    });
    return {
      ...preview,
      version: 4 as const,
      conversations: preview.conversations.map((row) => {
        if (!("seedIds" in row)) return row;
        if (row === legacyQv && !row.sampleQvSeedIds)
          return { ...row, sampleQvSeedIds: row.seedIds };
        if (preview.version === 3) return row;
        return withLegacyComparisonSurvey(
          preview.version === undefined ? restoreBylines(row) : row,
        );
      }),
    };
  })
  .transform((preview) => {
    // Older shared tabs already identified the starter Mapping separately.
    // Do not guess its identity from a title or from an invitation-only row.
    if (preview.sampleAnalysisIds.length !== 1) return preview;
    const [mappingId] = preview.sampleAnalysisIds;
    return {
      ...preview,
      conversations: preview.conversations.map((row) =>
        "seedIds" in row && row.sampleQvSeedIds && !row.sampleQvMappingId
          ? { ...row, sampleQvMappingId: mappingId }
          : row,
      ),
    };
  });

type Preview = z.infer<typeof previewSchema>;
interface PreviewSource {
  project: ParticipantProject;
  conversations: readonly ParticipantConversationCard[];
  conversationId?: string;
  hasSampleAnalysis: (id: string) => boolean;
  gatheringResponses: (
    row: CreatedProjectConversation,
  ) => readonly GatheringParticipantResponse[];
}

function publicConversation({
  row,
  gatheringResponses,
}: {
  row: CreatedProjectConversation;
  gatheringResponses: PreviewSource["gatheringResponses"];
}): CreatedProjectConversation {
  const {
    projectSlug,
    id,
    createdAt,
    status,
    setup,
    settings,
    linkedConversation,
    linkedSourceAtPublish,
  } = row;
  const publicGathering = hasPublicGatheringResponses(row);
  const privateGathering =
    setup.conversationType === "gathering" && !publicGathering;
  const publicComparisonItemAuthors = selectPublicComparisonItemAuthors({
    conversation: row,
  });
  return {
    projectSlug,
    id,
    createdAt,
    status,
    revision: 0,
    closedResultInputMode: row.closedResultInputMode,
    setup: privateGathering
      ? { ...setup, seedGatheringResponses: [] }
      : "rankingConfig" in setup && !setup.rankingConfig?.enabled
        ? { ...setup, rankingConfig: undefined }
        : setup,
    seedIds: privateGathering ? [] : row.seedIds,
    ...(row.sampleQvSeedIds && { sampleQvSeedIds: row.sampleQvSeedIds }),
    ...(row.sampleQvCapture && { sampleQvCapture: row.sampleQvCapture }),
    ...(row.sampleQvMappingId && { sampleQvMappingId: row.sampleQvMappingId }),
    ...(publicComparisonItemAuthors && { publicComparisonItemAuthors }),
    publicPolisModerationHistory:
      setup.conversationType === "polis"
        ? row.publicPolisModerationHistory?.map(({ id, text }) => ({
            id,
            text,
          }))
        : undefined,
    copiedParticipantResponses: publicGathering
      ? gatheringResponses(row).map(
          ({ responseSlugId, authorUsername, savedAt, answers }) => ({
            responseSlugId,
            authorUsername,
            savedAt,
            isSeed: false,
            answers: answers.map(({ fieldId, value }) => ({
              fieldId,
              value,
            })),
          }),
        )
      : undefined,
    settings: settings && {
      isIndexed: settings.isIndexed,
      authentication: settings.authentication,
      emailUpdates: settings.emailUpdates,
      activitySurvey: settings.activitySurvey,
      preferredOpinionGroupCount: settings.preferredOpinionGroupCount,
    },
    linkedConversation: linkedConversation && {
      sourceId: linkedConversation.sourceId,
      selection: linkedConversation.selection,
      selectedIds: publicGathering ? linkedConversation.selectedIds : [],
      reviews: [],
      closeSourceOnPublish: false,
    },
    linkedSourceAtPublish: linkedSourceAtPublish && {
      id: linkedSourceAtPublish.id,
      conversationType: linkedSourceAtPublish.conversationType,
      responseVisibility: linkedSourceAtPublish.responseVisibility,
      status: linkedSourceAtPublish.status,
      title: "",
      contributions: [],
    },
  };
}

export function participantPreviewData({
  project,
  conversations,
  conversationId,
  hasSampleAnalysis,
  gatheringResponses,
}: PreviewSource): Preview {
  const sampleAnalysisIds: string[] = [];
  const rows = conversations.map((row) => {
    // Forwarding a demo never upgrades an invitation to a readable activity.
    if (!("seedIds" in row)) return row;
    if (row.settings?.isIndexed === false && row.id !== conversationId) {
      const {
        projectSlug,
        id,
        createdAt,
        status,
        setup: { conversationType, title, description },
      } = row;
      return {
        projectSlug,
        id,
        createdAt,
        status,
        settings: { isIndexed: false },
        setup: { conversationType, title, description },
      } satisfies ParticipantConversationCard;
    }
    if (row.setup.conversationType === "polis" && hasSampleAnalysis(row.id))
      sampleAnalysisIds.push(row.id);
    return publicConversation({ row, gatheringResponses });
  });
  return {
    version: 4,
    project,
    conversations: rows,
    sampleAnalysisIds,
  };
}

export function previewLink(source: PreviewSource) {
  // The fragment is a capability to an in-memory blob, never participant
  // content in a URL, a server request, or an origin-wide persistent store.
  const url = URL.createObjectURL(
    new Blob([JSON.stringify(participantPreviewData(source))], {
      type: "application/json",
    }),
  );
  return {
    hash: hashPrefix + url.slice(url.lastIndexOf("/") + 1),
    dispose: () => {
      // Dismissing Share immediately after opening a background tab must not
      // revoke its handoff while the new document is still hydrating.
      window.setTimeout(() => {
        URL.revokeObjectURL(url);
      }, 30_000);
    },
  };
}

export async function readPreview({
  projectSlug,
  storage,
}: {
  projectSlug: string | undefined;
  storage: Pick<Storage, "getItem" | "setItem">;
}) {
  let preview: Preview;
  let importedHash: string | undefined;
  if (projectSlug && location.hash.startsWith(hashPrefix)) {
    // An explicit handoff must succeed on its own. Returning undefined here
    // would silently open the receiving tab's workspace for the same slug.
    const id = z.uuid().parse(location.hash.slice(hashPrefix.length));
    const response = await fetch(`blob:${location.origin}/${id}`);
    if (
      !response.ok ||
      response.headers.get("content-type") !== "application/json"
    ) {
      throw new Error("Participant preview is unavailable");
    }
    preview = previewSchema.parse(await response.json());
    if (preview.project.projectSlug !== projectSlug) {
      throw new Error("Participant preview belongs to a different project");
    }
    try {
      storage.setItem(storageKey, JSON.stringify(preview));
      importedHash = hashPrefix + id;
    } catch {
      // Use the validated in-memory preview. Keep its fragment for reloads.
    }
  } else {
    try {
      const saved = storage.getItem(storageKey);
      if (!saved) return undefined;
      preview = previewSchema.parse(JSON.parse(saved));
      if (projectSlug && preview.project.projectSlug !== projectSlug)
        return undefined;
    } catch {
      // An obsolete preview must not prevent the regular workspace loading.
      return undefined;
    }
  }
  return {
    ...preview,
    sampleAnalysisIds: new Set(preview.sampleAnalysisIds),
    importedHash,
    analysis: preview.sampleAnalysisIds.length
      ? samplePolisAnalysis()
      : undefined,
  };
}
