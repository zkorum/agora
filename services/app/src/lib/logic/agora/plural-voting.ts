import { z } from "zod";

import type { ProjectSurvey } from "../../../../../shared/src/projectSurvey.js";
import type { LinkedConversationSource } from "./linked-conversation.js";

const question = {
  questionId: z.uuid().toLowerCase(),
  version: z.int().positive(),
};
const rankingSource = z.discriminatedUnion("kind", [
  z.strictObject({ kind: z.literal("projectSurvey"), ...question }),
  z.strictObject({ kind: z.literal("activitySurvey"), ...question }),
  z.strictObject({
    kind: z.literal("linkedMappingSurvey"),
    conversationId: z.uuid(),
    ...question,
  }),
  z.strictObject({ kind: z.literal("mapping"), conversationId: z.uuid() }),
]);
export type RankingSource = z.infer<typeof rankingSource>;

export function rankingSourceIdentity(source: RankingSource): string {
  if (source.kind === "linkedMappingSurvey")
    return `${source.kind}:${source.conversationId.toLowerCase()}:${source.questionId.toLowerCase()}`;
  const id =
    source.kind === "mapping" ? source.conversationId : source.questionId;
  return `${source.kind}:${id.toLowerCase()}`;
}

// Versions pin results, but changing a version doesn't create a different
// grouping. Compare sets, not labels, option IDs, or selection order.
function sourceSetKey(identities: ReadonlySet<string>): string {
  return [...identities].sort().join("|");
}
export function rankingSourceSetKey(sources: readonly RankingSource[]): string {
  return sourceSetKey(new Set(sources.map(rankingSourceIdentity)));
}

export function rankingSourceKey(source: RankingSource): string {
  return source.kind === "mapping"
    ? rankingSourceIdentity(source)
    : `${rankingSourceIdentity(source)}:${source.version}`;
}

// Raw is implicit: it cannot be renamed, removed or assigned group sources.
export const rankingOptionNameLimit = 100;
export const rankingConfigSchema = z
  .strictObject({
    enabled: z.boolean().optional(),
    defaultOptionId: z.union([z.literal("raw"), z.uuid()]),
    options: z.array(
      z.strictObject({
        id: z.uuid(),
        label: z.string().trim().min(1).max(rankingOptionNameLimit),
        sources: z
          .array(rankingSource)
          .nonempty()
          .refine(
            (sources) =>
              new Set(sources.map(rankingSourceKey)).size === sources.length,
          ),
      }),
    ),
  })
  .refine(({ defaultOptionId, options }) => {
    const ids = new Set(options.map(({ id }) => id));
    const labels = new Set(options.map(({ label }) => label.toLowerCase()));
    return (
      ids.size === options.length &&
      labels.size === options.length &&
      (defaultOptionId === "raw" || ids.has(defaultOptionId))
    );
  })
  // Older settings encoded the switch solely by the presence of named rankings.
  .transform(({ enabled, defaultOptionId, options }) => ({
    enabled: enabled ?? options.length > 0,
    defaultOptionId,
    options,
  }));
export type RankingConfig = z.infer<typeof rankingConfigSchema>;

export function pluralVotingMappingIds({
  config,
  linkedSourceId,
}: {
  config: RankingConfig | undefined;
  linkedSourceId?: string;
}): string[] {
  const ids = new Set<string>();
  if (config?.enabled) {
    for (const { sources } of config.options) {
      for (const source of sources) {
        if (
          source.kind === "mapping" ||
          (source.kind === "linkedMappingSurvey" &&
            source.conversationId.toLowerCase() ===
              linkedSourceId?.toLowerCase())
        )
          ids.add(source.conversationId.toLowerCase());
      }
    }
  }
  return [...ids];
}

// Validate new configurations at write time. Old stored duplicates still need
// to load so their facilitator can resolve them.
export function hasUniqueRankingSources(config: RankingConfig): boolean {
  const seen = new Set<string>();
  for (const { sources } of config.options) {
    const identities = new Set(sources.map(rankingSourceIdentity));
    if (identities.size !== sources.length) return false;
    const key = sourceSetKey(identities);
    if (seen.has(key)) return false;
    seen.add(key);
  }
  return true;
}
export const rawRankingConfig = (): RankingConfig => ({
  enabled: false,
  defaultOptionId: "raw",
  options: [],
});

export interface RankingSourceChoice {
  source: RankingSource;
  /** Absent when a synthetic capture may use the pin but must not identify its source. */
  title: string | undefined;
  originTitle?: string;
  noMappingGroups?: true;
  mappingSolution?: LinkedConversationSource["mappingSolution"];
}

export interface RankingSourceCatalog {
  projectSurvey: ProjectSurvey | undefined;
  activitySurvey: ProjectSurvey | undefined;
  linkedSourceId?: string;
  projectSources: readonly (Pick<
    LinkedConversationSource,
    | "id"
    | "title"
    | "conversationType"
    | "noMappingGroups"
    | "mappingSolution"
    | "activitySurvey"
  > & { hideSourceDetails?: boolean })[];
}

export function rankingSourceChoices({
  projectSurvey,
  activitySurvey,
  projectSources,
  linkedSourceId,
}: RankingSourceCatalog): RankingSourceChoice[] {
  function questions({
    survey,
    origin,
  }: {
    survey: ProjectSurvey | undefined;
    origin:
      | { kind: "projectSurvey" | "activitySurvey" }
      | {
          kind: "linkedMappingSurvey";
          conversationId: string;
          title: string | undefined;
        };
  }): RankingSourceChoice[] {
    return (survey?.questions ?? [])
      .filter((q) => !q.multiple)
      .map((q) => {
        const pin = { questionId: q.id, version: q.semanticVersion ?? 1 };
        if (origin.kind === "linkedMappingSurvey")
          return {
            source: {
              kind: origin.kind,
              conversationId: origin.conversationId,
              ...pin,
            },
            // A private Mapping can still contribute to the synthetic score.
            // Its pin is needed for matching, not its prompt or title for display.
            title: origin.title === undefined ? undefined : q.prompt,
            originTitle: origin.title,
          };
        return { source: { kind: origin.kind, ...pin }, title: q.prompt };
      });
  }
  const linkedId = linkedSourceId?.toLowerCase();
  const linked =
    linkedId &&
    projectSources.find(
      (row) =>
        row.conversationType === "polis" && row.id.toLowerCase() === linkedId,
    );
  return [
    ...questions({ survey: projectSurvey, origin: { kind: "projectSurvey" } }),
    ...questions({
      survey: activitySurvey,
      origin: { kind: "activitySurvey" },
    }),
    ...(linked
      ? questions({
          survey: linked.activitySurvey,
          origin: {
            kind: "linkedMappingSurvey",
            conversationId: linked.id,
            title: linked.hideSourceDetails ? undefined : linked.title,
          },
        })
      : []),
    ...projectSources.flatMap(
      ({
        conversationType,
        id,
        title,
        noMappingGroups,
        mappingSolution,
        hideSourceDetails,
      }): RankingSourceChoice[] =>
        conversationType === "polis"
          ? [
              {
                source: { kind: "mapping", conversationId: id },
                title: hideSourceDetails ? undefined : title,
                noMappingGroups,
                mappingSolution,
              },
            ]
          : [],
    ),
  ];
}
