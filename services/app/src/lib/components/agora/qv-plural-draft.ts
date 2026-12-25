import type {
  QvPluralConfiguration,
  QvPluralSave,
} from "#lib/api/qv-plural-management.js";
import * as m from "#lib/paraglide/messages.js";

export type QvPluralDraft = Pick<
  QvPluralSave,
  "enabled" | "choices" | "expectedSourceVersion"
> & {
  defaultOptionId: QvPluralSave["defaultOptionId"];
};
export type QvPluralSource =
  QvPluralConfiguration["availableSources"][number]["source"];

export const rankingOptionLimit = 12;
export const rankingSourceLimit = 12;

export function qvPluralSourceLabels() {
  return {
    project_question: m.plural_project_questions(),
    activity_question: m.plural_this_survey(),
    linked_mapping_question: m.plural_linked_survey(),
    mapping: m.plural_opinion_groups(),
  } satisfies Record<QvPluralSource["kind"], string>;
}

export function qvPluralDraft(
  configuration: QvPluralConfiguration,
): QvPluralDraft {
  return {
    expectedSourceVersion: configuration.sourceVersion,
    enabled: configuration.enabled,
    defaultOptionId: configuration.defaultOptionId,
    choices: configuration.choices.map(({ optionId, label }) => ({
      kind: "existing",
      optionId,
      label,
    })),
  };
}

export function qvPluralMatches({
  configuration,
  draft,
}: {
  configuration: QvPluralConfiguration;
  draft: QvPluralDraft;
}) {
  return (
    configuration.enabled === draft.enabled &&
    configuration.defaultOptionId === draft.defaultOptionId &&
    configuration.choices.length === draft.choices.length &&
    draft.choices.every(({ optionId, label }, index) => {
      const saved = configuration.choices.at(index);
      // Saving an option seals its sources, so its ID identifies the source set.
      return saved?.optionId === optionId && saved.label === label;
    })
  );
}

export function qvPluralSourceKey(source: QvPluralSource): string {
  switch (source.kind) {
    case "project_question":
      return `p:${source.questionId}`;
    case "activity_question":
      return `a:${source.questionSlugId}`;
    case "linked_mapping_question":
      return `l:${source.questionSlugId}`;
    case "mapping":
      return `m:${source.conversationSlugId}`;
  }
}

function choiceSources({
  choice,
  configuration,
}: {
  choice: QvPluralDraft["choices"][number];
  configuration: QvPluralConfiguration;
}) {
  return choice.kind === "new"
    ? choice.sources
    : configuration.choices.find(({ optionId }) => optionId === choice.optionId)
        ?.sources;
}

export function qvPluralCloseOffers({
  draft,
  configuration,
}: {
  draft: QvPluralDraft;
  configuration: QvPluralConfiguration;
}): { id: string; title: string; conversationType: "polis" }[] {
  if (!draft.enabled) return [];
  const selected = new Set<string>();
  for (const choice of draft.choices) {
    for (const source of choiceSources({ choice, configuration }) ?? []) {
      if (
        source.kind === "mapping" ||
        source.kind === "linked_mapping_question"
      )
        selected.add(qvPluralSourceKey(source));
    }
  }
  const offers = new Map<string, string>();
  for (const { source, mapping } of configuration.availableSources) {
    if (mapping?.canClose && selected.has(qvPluralSourceKey(source)))
      offers.set(mapping.conversationSlugId, mapping.title);
  }
  return Array.from(offers, ([id, title]) => ({
    id,
    title,
    conversationType: "polis",
  }));
}

export function qvPluralDuplicateSourceSet({
  draft,
  configuration,
}: {
  draft: QvPluralDraft;
  configuration: QvPluralConfiguration;
}) {
  const seen = new Map<string, string>();
  for (const choice of draft.choices) {
    const sources = choiceSources({ choice, configuration });
    if (!sources?.length) continue;
    const keys = sources.flatMap((source) =>
      source.kind === "unavailable" ? [] : [qvPluralSourceKey(source)],
    );
    // A redacted identity cannot be compared to another source set.
    if (keys.length !== sources.length) continue;
    const key = keys.sort().join(",");
    const previous = seen.get(key);
    if (previous !== undefined) return previous;
    seen.set(key, choice.label.trim());
  }
}
