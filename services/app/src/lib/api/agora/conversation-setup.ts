import { z } from "zod";

import { draftAuthoringContentSchema } from "$logic/agora/conversation-authoring-content.js";
import {
  acceptsConversationSettings,
  type ConversationEditorSettings,
  conversationSettingsSchema,
  defaultResultInputMode,
  resultInputModeSchema,
  submittedConversationDetails,
  submittedEditorSettingsSchema,
} from "$logic/agora/conversation-settings.js";
import {
  type LinkedConversation,
  linkedConversationSchema,
  linkedSourceAtPublishSchema,
} from "$logic/agora/linked-conversation.js";
import { rankingConfigSchema } from "$logic/agora/plural-voting.js";
import { hasPrioritizationResultItems } from "$logic/agora/prioritization-analysis.js";
import {
  parsePrioritizationItem,
  prioritizationItemAuthorSchema,
  prioritizationItemText,
} from "$logic/agora/prioritization-item.js";
import type { PrioritizationMethod } from "$logic/agora/prioritization-method.js";
import { projectSlugSchema } from "$logic/agora/project-creation.js";

import {
  createGatheringAnswerParser,
  gatheringCreation,
} from "../../../../../shared/src/gathering.js";
import { MAX_SEED_GATHERING_RESPONSES_PER_CREATION } from "../../../../../shared/src/gatheringLimits.js";
import { ZodDetectedSourceLanguageCode } from "../../../../../shared/src/languages.js";
import { htmlToCountedText } from "../../../../../shared/src/richText.js";
import {
  getDuplicateSeedOpinionIndexes,
  MAX_SEED_OPINIONS_PER_SUBMISSION,
} from "../../../../../shared/src/seedOpinions.js";
import {
  countUnicodeCodePoints,
  hasVisiblePlainText,
  MAX_LENGTH_OPINION,
} from "../../../../../shared/src/shared.js";
import { editorContent } from "./draft-authoring.js";
import type { ProjectsApi } from "./projects.js";

const plainText = (max: number) =>
  z
    .string()
    .trim()
    .refine((text) => countUnicodeCodePoints(text) <= max);
const opinion = plainText(MAX_LENGTH_OPINION).refine(hasVisiblePlainText);
const seedOpinions = z.array(opinion);

const newGathering = gatheringCreation.options[0];
const newGatheringContent = newGathering.omit({ gatheringMode: true }).extend({
  // A published snapshot may include seeds added in later submissions.
  seedGatheringResponses: newGathering.shape.seedGatheringResponses
    .unwrap()
    .element.array()
    .default([]),
});
const gatheringSetup = z
  .looseObject({
    ...submittedConversationDetails,
    conversationType: z.literal("gathering"),
  })
  .transform(
    ({ title, description, conversationType, ...content }, context) => {
      // The packages version Zod independently. Share the parsed value rather
      // than embedding a shared-package Zod instance in the app's union.
      const parsed = newGatheringContent.safeParse(content);
      if (!parsed.success) {
        for (const { path, message } of parsed.error.issues)
          context.addIssue({ code: "custom", path, message });
        return z.NEVER;
      }
      const setup = { title, description, conversationType, ...parsed.data };
      if (setup.seedGatheringResponses.length === 0) return setup;
      const parseAnswers = createGatheringAnswerParser(setup.responseFormat);
      const seedGatheringResponses = [];
      for (const [index, answers] of setup.seedGatheringResponses.entries()) {
        try {
          seedGatheringResponses.push(parseAnswers(answers));
        } catch {
          context.addIssue({
            code: "custom",
            path: ["seedGatheringResponses", index],
            message: "Response does not match the Gathering format",
          });
          return z.NEVER;
        }
      }
      return { ...setup, seedGatheringResponses };
    },
  );

const authoredItem = z.string().transform((value, ctx) => {
  const result = parsePrioritizationItem(value);
  if (result.success) return result.content.html;
  ctx.addIssue({ code: "custom", message: result.reason });
  return z.NEVER;
});

function setupSchema(item: typeof authoredItem | z.ZodString) {
  return z.discriminatedUnion("conversationType", [
    gatheringSetup,
    z.strictObject({
      ...submittedConversationDetails,
      conversationType: z.literal("polis"),
      display: z.enum(["feed", "deck"]),
      allowNewOpinions: z.boolean(),
      seedOpinions,
    }),
    z.discriminatedUnion("prioritizationType", [
      z.strictObject({
        ...submittedConversationDetails,
        conversationType: z.literal("prioritizing"),
        prioritizationType: z.literal("comparisons"),
        comparisonMethod: z.enum(["pairwise", "bws"]),
        allowParticipantStatements: z.boolean(),
        seedOpinions: z.array(item),
      }),
      z.strictObject({
        ...submittedConversationDetails,
        conversationType: z.literal("prioritizing"),
        prioritizationType: z.literal("qv"),
        allowOpposition: z.boolean(),
        rankingConfig: rankingConfigSchema.optional(),
        seedStatements: z.array(z.strictObject({ content: item })),
      }),
    ]),
  ]);
}

const publishedConversationSetupSchema = setupSchema(authoredItem);
const storedSetupSchema = setupSchema(z.string());

export const linkedConversationSetupSchema =
  publishedConversationSetupSchema.superRefine((setup, context) => {
    if (setup.conversationType === "gathering") {
      if (
        setup.seedGatheringResponses.length >
        MAX_SEED_GATHERING_RESPONSES_PER_CREATION
      )
        context.addIssue({
          code: "custom",
          path: ["seedGatheringResponses"],
          message: "Too many initial Gathering responses",
        });
      return;
    }
    const isQv = "seedStatements" in setup;
    const statements = isQv
      ? setup.seedStatements.map(({ content }) => content)
      : setup.seedOpinions;
    if (
      setup.conversationType === "polis" &&
      statements.length > MAX_SEED_OPINIONS_PER_SUBMISSION
    ) {
      context.addIssue({
        code: "custom",
        path: ["seedOpinions"],
        message: "Too many initial statements",
      });
      return;
    }
    const duplicates = getDuplicateSeedOpinionIndexes({
      opinions: statements.map((content, index) => ({
        // authoredItem already sanitized each rich-text statement in this schema.
        plainText:
          setup.conversationType === "prioritizing"
            ? htmlToCountedText(content)
            : content,
        index,
      })),
      existingOpinions: [],
    });
    for (const index of duplicates)
      context.addIssue({
        code: "custom",
        path: isQv
          ? ["seedStatements", index, "content"]
          : ["seedOpinions", index],
        message: "Duplicate seed statement",
      });
  });

function hasQvSeed(setup: ConversationSetup): boolean {
  return !("seedStatements" in setup) || setup.seedStatements.length > 0;
}

export const conversationSetupSchema = linkedConversationSetupSchema.refine(
  hasQvSeed,
  { path: ["seedStatements"], message: "Add at least one statement" },
);

export type ConversationSetup = z.infer<
  typeof publishedConversationSetupSchema
>;
/** Invitation-only summaries omit method details. */
export function setupPrioritizationMethod(
  setup:
    | ConversationSetup
    | {
        conversationType: ConversationSetup["conversationType"];
        prioritizationType?: never;
      },
): PrioritizationMethod | undefined {
  if (setup.conversationType !== "prioritizing" || !setup.prioritizationType)
    return undefined;
  return setup.prioritizationType === "qv" ? "qv" : setup.comparisonMethod;
}

export function conversationSeeds(setup: ConversationSetup) {
  if (setup.conversationType === "gathering")
    return setup.seedGatheringResponses;
  return "seedStatements" in setup ? setup.seedStatements : setup.seedOpinions;
}
const seedIdsSchema = z
  .array(z.string().min(1))
  .refine((ids) => new Set(ids).size === ids.length, "Duplicate seed identity");
const activityStatus = z.enum(["open", "closed"]);
const storedAnswers =
  draftAuthoringContentSchema.shape.responses.element.shape.answers;
export const createdProjectConversationSchema = z
  .strictObject({
    projectSlug: projectSlugSchema,
    id: z.uuid(),
    createdAt: z.iso.datetime(),
    status: activityStatus.default("open"),
    // Mock selection for the current close; sample report frames never change.
    closedResultInputMode: resultInputModeSchema.optional(),
    sourceLanguageCode: z
      .enum(ZodDetectedSourceLanguageCode.options)
      .optional(),
    revision: z.number().int().nonnegative().default(0),
    // Previously saved content can exceed the current authoring budgets.
    setup: storedSetupSchema,
    seedIds: seedIdsSchema.optional(),
    // The local example's tally belongs to these original statement identities.
    sampleQvSeedIds: seedIdsSchema.optional(),
    // Absent on the original, four-ballot Riverside capture.
    sampleQvCapture: z.literal("riverside-groups").optional(),
    sampleQvMappingId: z.uuid().optional(),
    // Older mock snapshots included unused QV attribution. Discard it on read.
    publicQvItemAuthors: z.unknown().optional(),
    publicComparisonItemAuthors: z
      .record(z.string(), prioritizationItemAuthorSchema)
      .optional(),
    settings: conversationSettingsSchema.optional(),
    linkedConversation: linkedConversationSchema.optional(),
    linkedSourceAtPublish: linkedSourceAtPublishSchema.optional(),
    // Public, read-only moderation history is separate from both votable
    // opinions and facilitator-only review data.
    publicPolisModerationHistory: z
      .array(z.strictObject({ id: z.string().min(1), text: z.string().min(1) }))
      .optional(),
    copiedParticipantResponses: z
      .array(
        z.strictObject({
          responseSlugId: z.string(),
          authorUsername: z.string().optional(),
          savedAt: z.string(),
          isSeed: z.literal(false),
          answers: storedAnswers,
        }),
      )
      .optional(),
  })
  .refine(
    ({ closedResultInputMode, setup, status }) =>
      closedResultInputMode === undefined ||
      (status === "closed" && setup.conversationType !== "gathering"),
    {
      path: ["closedResultInputMode"],
      message: "No closed analysis selection for this activity",
    },
  )
  .refine(
    ({ setup, linkedConversation }) => !!linkedConversation || hasQvSeed(setup),
    {
      path: ["setup", "seedStatements"],
      message: "Add at least one statement",
    },
  )
  .refine(
    ({ setup, settings }) =>
      acceptsConversationSettings({
        conversationType: setup.conversationType,
        settings,
      }),
    {
      path: ["settings"],
      message: "Analysis settings do not apply to this activity type",
    },
  )
  .transform(
    (
      {
        publicQvItemAuthors: _legacyQvAuthors,
        sampleQvSeedIds,
        sampleQvCapture,
        sampleQvMappingId,
        ...record
      },
      ctx,
    ) => {
      const seeds = conversationSeeds(record.setup);
      // Older session records stored only ordered content. Bootstrap IDs from the
      // original positions; every subsequent edit stores the surviving IDs.
      const seedIds =
        record.seedIds ?? seeds.map((_, index) => `${record.id}:seed:${index}`);
      if (seedIds.length !== seeds.length) {
        ctx.addIssue({
          code: "custom",
          path: ["seedIds"],
          message: "Each seed needs one identity",
        });
        return z.NEVER;
      }
      const closedResultInputMode =
        record.status === "closed" &&
        record.setup.conversationType !== "gathering"
          ? (record.closedResultInputMode ?? "closing")
          : undefined;
      const sampleIds = new Set(sampleQvSeedIds);
      return {
        ...record,
        seedIds,
        ...(record.setup.conversationType === "prioritizing" &&
          record.setup.prioritizationType === "qv" &&
          record.setup.allowOpposition &&
          ((!record.linkedConversation && !record.linkedSourceAtPublish) ||
            (sampleQvMappingId &&
              record.linkedSourceAtPublish?.conversationType === "polis" &&
              record.linkedSourceAtPublish.id === sampleQvMappingId &&
              record.linkedConversation?.sourceId === sampleQvMappingId)) &&
          sampleQvSeedIds?.length === seedIds.length &&
          seedIds.every((id) => sampleIds.has(id)) && {
            sampleQvSeedIds,
            ...(sampleQvCapture && { sampleQvCapture }),
            ...(sampleQvMappingId && { sampleQvMappingId }),
          }),
        ...(closedResultInputMode && { closedResultInputMode }),
      };
    },
  )
  .refine(
    ({ publicPolisModerationHistory: history, setup, seedIds }) => {
      if (!history?.length) return true;
      if (setup.conversationType !== "polis") return false;
      const ids = new Set(seedIds);
      for (const { id } of history) {
        if (ids.has(id)) return false;
        ids.add(id);
      }
      return true;
    },
    {
      path: ["publicPolisModerationHistory"],
      message:
        "Moderation history must contain distinct, non-votable Mapping statements",
    },
  );
export type CreatedProjectConversation = z.infer<
  typeof createdProjectConversationSchema
>;

/** A closed ballot can have statements without a published QV tally. */
export function hasSwitchableClosedResult({
  conversation,
  hasMappingAnalysis,
  previewPrioritizationAnalysis,
}: {
  conversation: CreatedProjectConversation;
  hasMappingAnalysis: boolean;
  previewPrioritizationAnalysis: ProjectsApi["previewPrioritizationAnalysis"];
}): boolean {
  const { setup, status, seedIds } = conversation;
  if (status !== "closed") return false;
  switch (setup.conversationType) {
    case "gathering":
      return false;
    case "polis":
      return hasMappingAnalysis;
    case "prioritizing":
      if (setup.prioritizationType === "qv") {
        const analysis = previewPrioritizationAnalysis?.({
          conversation,
          audience: "participant",
          method: "qv",
          allowOpposition: setup.allowOpposition,
          items: editorContent({ source: setup, seedIds }).statements,
        });
        return analysis?.method === "qv" && analysis.tally !== undefined;
      }
      return hasPrioritizationResultItems({
        method: setup.comparisonMethod,
        itemCount: seedIds.length,
      });
  }
}

/** Snapshot this close's default without touching older report frames. */
export function closeMockActivity(
  conversation: CreatedProjectConversation,
): CreatedProjectConversation {
  return {
    ...conversation,
    status: "closed",
    revision: conversation.revision + 1,
    closedResultInputMode:
      conversation.setup.conversationType === "gathering"
        ? undefined
        : defaultResultInputMode(conversation.settings),
  };
}

/** A public byline follows the same statement through a reorder, not a rewrite. */
export function selectPublicComparisonItemAuthors({
  conversation,
  edit,
}: {
  conversation: CreatedProjectConversation;
  edit?: Pick<CreatedProjectConversation, "setup" | "seedIds">;
}): CreatedProjectConversation["publicComparisonItemAuthors"] {
  const { setup, seedIds, publicComparisonItemAuthors: authors } = conversation;
  if (
    !authors ||
    setup.conversationType !== "prioritizing" ||
    setup.prioritizationType !== "comparisons" ||
    conversation.linkedSourceAtPublish?.conversationType === "gathering" ||
    (conversation.linkedConversation && !conversation.linkedSourceAtPublish)
  )
    return undefined;

  let editedContent: Map<string, string> | undefined;
  if (edit) {
    if (
      edit.setup.conversationType !== "prioritizing" ||
      edit.setup.prioritizationType !== "comparisons"
    )
      return undefined;
    editedContent = new Map();
    for (const [index, id] of edit.seedIds.entries())
      editedContent.set(id, edit.setup.seedOpinions[index]);
  }
  const bylines: [string, z.infer<typeof prioritizationItemAuthorSchema>][] =
    [];
  for (const [index, id] of seedIds.entries()) {
    if (!Object.hasOwn(authors, id)) continue;
    if (editedContent && editedContent.get(id) !== setup.seedOpinions[index])
      continue;
    const { username, createdAt } = authors[id];
    bylines.push([id, { username, createdAt }]);
  }
  return bylines.length ? Object.fromEntries(bylines) : undefined;
}

export interface PublishConversationDraftInput {
  projectSlug: string;
  draftId: string;
  /** Manual seeds only. The write resolves linked content from the current source. */
  setup: ConversationSetup;
  linkedConversation?: LinkedConversation | null;
  closeMappingIds?: string[];
  manualSeedIds?: string[];
}

// Record defaults migrate old storage. Commands must explicitly request a status.
export const updateCreatedConversationSchema = z.strictObject({
  projectSlug: projectSlugSchema,
  conversationId: z.uuid(),
  expectedRevision: z.number().int().nonnegative(),
  change: z.discriminatedUnion("kind", [
    z.strictObject({
      kind: z.literal("status"),
      status: activityStatus,
      closeMappingIds: z.array(z.uuid()).optional(),
    }),
    z.strictObject({
      kind: z.literal("settings"),
      editorSettings: submittedEditorSettingsSchema,
      closeMappingIds: z.array(z.uuid()).optional(),
    }),
    z.strictObject({
      kind: z.literal("setup"),
      setup: storedSetupSchema,
      seedIds: seedIdsSchema,
      closeMappingIds: z.array(z.uuid()).optional(),
    }),
  ]),
});
export type UpdateCreatedConversationInput = z.infer<
  typeof updateCreatedConversationSchema
>;

/** Update only the fields the settings dialog owns. Keep participant content
 * and seed collections intact, including historical data outside current limits. */
export function applyPublishedEditorSettings({
  setup,
  editorSettings: { title, description, participation },
}: {
  setup: ConversationSetup;
  editorSettings: ConversationEditorSettings;
}): ConversationSetup | undefined {
  switch (setup.conversationType) {
    case "polis":
      if (participation.kind !== "polis") return undefined;
      return {
        ...setup,
        title,
        description,
        display: participation.display,
        allowNewOpinions: participation.allowNewOpinions,
      };
    case "gathering":
      if (
        participation.kind !== "gathering" ||
        participation.responseVisibility !== setup.responseVisibility
      )
        return undefined;
      return {
        ...setup,
        title,
        description,
        allowNewResponses: participation.allowNewResponses,
      };
    case "prioritizing":
      if (participation.kind !== "prioritizing") return undefined;
      if (setup.prioritizationType === "qv") {
        if (
          participation.method !== "qv" ||
          participation.allowOpposition !== setup.allowOpposition
        )
          return undefined;
        return {
          ...setup,
          title,
          description,
          rankingConfig: participation.rankingConfig ?? setup.rankingConfig,
        };
      }
      if (participation.method !== setup.comparisonMethod) return undefined;
      return {
        ...setup,
        title,
        description,
        allowParticipantStatements: participation.allowParticipantStatements,
      };
  }
}

/** Historical documents may be kept unchanged, but not submitted as new items. */
export function normalizePublishedEdit({
  previous,
  next,
}: {
  previous: ConversationSetup;
  next: ConversationSetup;
}): ConversationSetup {
  if (
    previous.conversationType !== "prioritizing" ||
    next.conversationType !== "prioritizing" ||
    previous.prioritizationType !== next.prioritizationType
  )
    return next;
  const unchanged = new Map<string, number>();
  const old =
    previous.prioritizationType === "qv"
      ? previous.seedStatements.map(({ content }) => content)
      : previous.seedOpinions;
  for (const content of old)
    unchanged.set(content, (unchanged.get(content) ?? 0) + 1);
  function normalize(content: string) {
    const count = unchanged.get(content) ?? 0;
    if (!count) return authoredItem.parse(content);
    unchanged.set(content, count - 1);
    return content;
  }
  return next.prioritizationType === "qv"
    ? {
        ...next,
        seedStatements: next.seedStatements.map(({ content }) => ({
          content: normalize(content),
        })),
      }
    : { ...next, seedOpinions: next.seedOpinions.map(normalize) };
}

function sameItems<T>({
  left,
  right,
  matches,
}: {
  left: readonly T[];
  right: readonly T[];
  matches: (pair: { a: T; b: T }) => boolean;
}): boolean {
  return (
    left.length === right.length &&
    left.every((a, index) => {
      const b = right[index];
      return b !== undefined && matches({ a, b });
    })
  );
}

type GatheringSetup = Extract<
  ConversationSetup,
  { conversationType: "gathering" }
>;

function onlyRemovedResponses({
  previous,
  next,
  previousIds,
  nextIds,
}: {
  previous: GatheringSetup["seedGatheringResponses"];
  next: GatheringSetup["seedGatheringResponses"];
  previousIds: readonly string[];
  nextIds: readonly string[];
}): boolean {
  if (next.length > previous.length) return false;
  let kept = 0;
  for (const [index, row] of previous.entries()) {
    const candidate = next.at(kept);
    if (!candidate) break;
    if (
      previousIds[index] === nextIds[kept] &&
      sameItems({
        left: row,
        right: candidate,
        matches: ({ a, b }) => a.fieldId === b.fieldId && a.value === b.value,
      })
    )
      kept++;
  }
  return kept === next.length;
}

// The mock models an authorized facilitator and stores no participant votes.
// Preview responses and demonstration moderation must never affect editability.
export function canApplyPublishedSetup({
  current,
  next,
  seedIds = current.seedIds,
}: {
  current: Pick<
    CreatedProjectConversation,
    "setup" | "status" | "linkedSourceAtPublish" | "linkedConversation"
  > & { seedIds: readonly string[] };
  next: ConversationSetup;
  seedIds?: readonly string[];
}): boolean {
  const previous = current.setup;
  if (!current.linkedConversation && !hasQvSeed(next)) return false;
  if (
    current.linkedSourceAtPublish?.conversationType === "gathering" &&
    next.conversationType === "prioritizing" &&
    next.prioritizationType === "comparisons" &&
    next.allowParticipantStatements
  )
    return false;
  if (next.conversationType === "gathering") {
    if (
      previous.conversationType !== "gathering" ||
      next.responseVisibility !== previous.responseVisibility ||
      !sameItems({
        left: previous.responseFormat,
        right: next.responseFormat,
        matches: ({ a, b }) =>
          a.fieldId === b.fieldId &&
          a.label === b.label &&
          a.required === b.required &&
          a.characterLimit === b.characterLimit,
      })
    )
      return false;
    return (
      current.status === "open" ||
      onlyRemovedResponses({
        previous: previous.seedGatheringResponses,
        next: next.seedGatheringResponses,
        previousIds: current.seedIds,
        nextIds: seedIds,
      })
    );
  }
  if (next.conversationType !== previous.conversationType) return false;
  if (next.conversationType === "prioritizing") {
    if (previous.conversationType !== "prioritizing") return false;
    if (next.prioritizationType === "qv") {
      if (
        previous.prioritizationType !== "qv" ||
        previous.allowOpposition !== next.allowOpposition
      )
        return false;
      if (current.status === "closed")
        return (
          seedIds.every((id, index) => id === current.seedIds[index]) &&
          sameItems({
            left: previous.seedStatements,
            right: next.seedStatements,
            matches: ({ a, b }) => a.content === b.content,
          })
        );
      return canChangeSeeds({
        previous: previous.seedStatements.map(({ content }) => content),
        next: next.seedStatements.map(({ content }) => content),
        toText: prioritizationItemText,
      });
    }
    if (
      previous.prioritizationType !== "comparisons" ||
      next.comparisonMethod !== previous.comparisonMethod
    )
      return false;
  }
  if (!("seedOpinions" in previous)) return false;
  return canChangeSeeds({
    previous: previous.seedOpinions,
    next: next.seedOpinions,
    toText:
      next.conversationType === "prioritizing"
        ? prioritizationItemText
        : (text) => text,
  });
}

function canChangeSeeds({
  previous,
  next,
  toText,
}: {
  previous: readonly string[];
  next: readonly string[];
  toText: (seed: string) => string;
}): boolean {
  // Existing mock activities may predate duplicate checks. Only new/edited
  // text can introduce a conflict; an unrelated settings edit must still work.
  const remaining = new Map<string, number>();
  for (const text of previous)
    remaining.set(text, (remaining.get(text) ?? 0) + 1);
  const retained: string[] = [];
  const submitted: { index: number; plainText: string }[] = [];
  for (const [index, text] of next.entries()) {
    const count = remaining.get(text) ?? 0;
    if (count) {
      remaining.set(text, count - 1);
      retained.push(text);
    } else submitted.push({ index, plainText: toText(text) });
  }
  // The backend bounds additions separately from edits/deletions. A snapshot
  // needs at least one edit/delete per previously unmatched seed, and one add
  // per net new row; the lifetime number of seeds is not the batch limit.
  if (
    previous.length - retained.length > MAX_SEED_OPINIONS_PER_SUBMISSION ||
    next.length - previous.length > MAX_SEED_OPINIONS_PER_SUBMISSION
  )
    return false;
  // A settings edit or removal alone cannot introduce a duplicate. Don't
  // re-parse every historical document just to save an unrelated setting.
  if (submitted.length === 0) return true;
  return (
    getDuplicateSeedOpinionIndexes({
      opinions: submitted,
      existingOpinions: retained.map(toText),
    }).length === 0
  );
}
