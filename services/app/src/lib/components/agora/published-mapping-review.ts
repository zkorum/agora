import type {
  MappingSetupChanges,
  PublishedMappingSetup as Setup,
} from "#lib/api/published-mapping-setup.js";
import * as m from "#lib/paraglide/messages.js";
import { getProjectBodyStatus } from "$logic/agora/project-rich-text.js";
import type {
  PublishedConflict,
  PublishedReview,
  PublishedSummary,
} from "$logic/agora/published-activity-review.js";
import {
  compareEdit,
  type EditChoice,
  type EditValues,
} from "$logic/shared/compare-edit.js";

import { htmlToCountedText } from "../../../../../shared/src/richText.js";
import { normalizeUserRichTextHtml } from "../../../../../shared/src/richTextHtml.js";
import { getDuplicateSeedOpinionIndexes } from "../../../../../shared/src/seedOpinions.js";

type Settings = Pick<
  MappingSetupChanges,
  | "votingPresentation"
  | "allowParticipantStatements"
  | "aiLabelingEnabled"
  | "preferredOpinionGroupCount"
>;
type MappingSeedEdit = {
  slugId: string;
  original: string;
} & ({ action: "edit"; content: string } | { action: "delete" });
export interface MappingProposal extends Settings {
  title?: { expected: string; value: string };
  description?: { expected: string; value: string };
  changes: MappingSeedEdit[];
  additions: { id: string; content: string }[];
}
export type MappingEditTarget =
  | Exclude<keyof MappingProposal, "changes" | "additions">
  | MappingSeedEdit
  | MappingProposal["additions"][number];

export function voteLabel(value: Setup["votingPresentation"]) {
  return value === "list"
    ? m.published_mapping_list()
    : m.published_mapping_one_at_a_time();
}

function toggle(value: boolean | undefined) {
  if (value === undefined) return m.editor_conflict_empty();
  return value
    ? m.project_create_dynamic_translation_on()
    : m.project_create_dynamic_translation_off();
}

function statement(value: string | undefined) {
  return value === undefined ? m.statement_deleted() : htmlToCountedText(value);
}

function seedRestriction(seed: Setup["seedOpinions"][number] | undefined) {
  if (!seed) return m.mapping_draft_statement_refused();
  if (seed.editing.allowed) return;
  return seed.editing.reason === "has_votes"
    ? m.published_mapping_statement_has_votes()
    : m.mapping_draft_statement_refused();
}

function settingValues<T>({
  edit,
  saved,
}: {
  edit: { expected: T; value: T };
  saved: T;
}): EditValues<T> {
  return { original: edit.expected, current: saved, mine: edit.value };
}

// Each decision is relative to the value shown when that field was edited.
// Only the reviewed snapshot supplies versions and expected values for writes.
export function reviewPublishedMapping({
  current,
  proposal,
  undo,
  choices,
}: {
  current: Setup;
  proposal: MappingProposal;
  undo: (target: MappingEditTarget) => void;
  choices?: ReadonlyMap<string, EditChoice>;
}): PublishedReview {
  const setup: MappingSetupChanges = {};
  const conflicts: PublishedConflict[] = [];
  const summary: PublishedSummary[] = [];
  const locked =
    current.titleEditing === "allowed"
      ? undefined
      : m.published_mapping_title_locked();

  function include<T>({
    target,
    label,
    values,
    format,
    mineUnavailable = locked,
  }: {
    target: MappingEditTarget;
    label: string;
    values: EditValues<T>;
    format: (value: T) => string;
    mineUnavailable?: string;
  }) {
    const decision = compareEdit(values);
    if (decision === "current") return false;
    const key =
      typeof target === "string"
        ? target
        : "slugId" in target
          ? `seed:${target.slugId}`
          : `add:${target.id}`;
    const before = format(values.current);
    const after = format(values.mine);
    if (decision === "conflict" || mineUnavailable) {
      const choice = choices?.get(key);
      if (choice === "current") return false;
      if (choice !== "mine" || mineUnavailable) {
        conflicts.push({
          key,
          label,
          original: format(values.original),
          current: before,
          mine: after,
          mineUnavailable,
        });
        return false;
      }
    }
    summary.push({
      key,
      label,
      before,
      after,
      undo: () => {
        undo(target);
      },
    });
    return true;
  }

  const {
    title,
    description,
    votingPresentation,
    allowParticipantStatements,
    aiLabelingEnabled,
    preferredOpinionGroupCount,
  } = proposal;
  if (
    title &&
    include({
      target: "title",
      label: m.conversation_settings_name(),
      values: {
        original: title.expected,
        current: current.conversationTitle,
        mine: title.value.trim(),
      },
      format: (value) => value,
    })
  )
    setup.conversationTitle = title.value.trim();

  // Title and body are independent decisions sharing one content version.
  // A title-only edit must carry the latest body, never the opening body.
  const body = description && getProjectBodyStatus(description.value).html;
  const keepBody =
    description &&
    body !== undefined &&
    include({
      target: "description",
      label: m.conversation_settings_description(),
      values: {
        original: getProjectBodyStatus(description.expected).html,
        current: getProjectBodyStatus(current.conversationBody ?? "").html,
        mine: body,
      },
      format: (value) =>
        htmlToCountedText(value) || m.authoring_no_description(),
    });
  if (keepBody || setup.conversationTitle !== undefined)
    setup.description = {
      expectedSourceVersion: current.sourceVersion,
      conversationBody: keepBody
        ? body || null
        : (current.conversationBody ?? null),
    };

  if (
    votingPresentation &&
    include({
      target: "votingPresentation",
      label: m.published_mapping_presentation(),
      values: settingValues({
        edit: votingPresentation,
        saved: current.votingPresentation,
      }),
      format: voteLabel,
    })
  )
    setup.votingPresentation = {
      expected: current.votingPresentation,
      value: votingPresentation.value,
    };
  if (
    aiLabelingEnabled &&
    include({
      target: "aiLabelingEnabled",
      label: m.conversation_settings_ai_labels(),
      values: settingValues({
        edit: aiLabelingEnabled,
        saved: current.aiLabelingEnabled,
      }),
      format: toggle,
    })
  )
    setup.aiLabelingEnabled = {
      expected: current.aiLabelingEnabled,
      value: aiLabelingEnabled.value,
    };
  if (
    preferredOpinionGroupCount &&
    include({
      target: "preferredOpinionGroupCount",
      label: m.conversation_settings_preferred_groups(),
      values: settingValues({
        edit: preferredOpinionGroupCount,
        saved: current.preferredOpinionGroupCount,
      }),
      format: (value) =>
        value === null
          ? m.polis_controls_auto()
          : m.polis_controls_groups({ count: value }),
    })
  )
    setup.preferredOpinionGroupCount = {
      expected: current.preferredOpinionGroupCount,
      value: preferredOpinionGroupCount.value,
    };
  const policy = current.participantStatements;
  if (
    allowParticipantStatements &&
    include({
      target: "allowParticipantStatements",
      label: m.conversation_settings_allow_opinions(),
      values: settingValues({
        edit: allowParticipantStatements,
        saved: policy.supported ? policy.enabled : undefined,
      }),
      format: toggle,
      mineUnavailable: policy.supported
        ? locked
        : m.participation_settings_locked(),
    }) &&
    policy.supported
  )
    setup.allowParticipantStatements = {
      expected: policy.enabled,
      value: allowParticipantStatements.value,
    };

  const existing = new Map(
    current.seedOpinions.map((seed) => [seed.slugId, seed]),
  );
  const closed = current.isClosed ? m.authoring_closed_content() : undefined;
  const changes: NonNullable<MappingSetupChanges["seedOpinionChanges"]> = [];
  for (const edit of proposal.changes) {
    const { slugId } = edit;
    const seed = existing.get(slugId);
    const removing = edit.action === "delete";
    if (
      !include({
        target: edit,
        label: removing
          ? m.authoring_delete_statement()
          : m.authoring_edit_statement(),
        values: {
          original: normalizeUserRichTextHtml(edit.original),
          current: seed && normalizeUserRichTextHtml(seed.content),
          mine: removing ? undefined : normalizeUserRichTextHtml(edit.content),
        },
        format: statement,
        // Votes and closure prevent rewording, not removal.
        mineUnavailable:
          locked ?? (removing ? undefined : (closed ?? seedRestriction(seed))),
      }) ||
      !seed
    )
      continue;
    const { sourceVersion } = seed;
    changes.push(
      removing
        ? { action: "delete", slugId, sourceVersion }
        : { action: "edit", slugId, sourceVersion, content: edit.content },
    );
    existing.delete(slugId);
  }
  const additions = proposal.additions.filter((addition) =>
    include({
      target: addition,
      label: m.authoring_add_statement(),
      values: { original: "", current: "", mine: addition.content },
      format: htmlToCountedText,
      mineUnavailable: locked ?? closed,
    }),
  );
  if (conflicts.length)
    return {
      kind: "conflict",
      conflicts,
      resolve: (next) =>
        reviewPublishedMapping({ current, proposal, undo, choices: next }),
    };
  if (!summary.length) return { kind: "satisfied" };

  // Re-evaluate the final set after choices or Undo. A retained removal
  // may have been what made a replacement or a wording swap possible.
  const wording = [
    ...changes.flatMap((change) =>
      change.action === "edit" ? [change.content] : [],
    ),
    ...additions.map(({ content }) => content),
  ];
  if (
    wording.length &&
    getDuplicateSeedOpinionIndexes({
      opinions: wording.map((html, index) => ({
        index,
        plainText: htmlToCountedText(html),
      })),
      existingOpinions: [...existing.values()].map(({ content }) =>
        htmlToCountedText(content),
      ),
    }).length
  )
    return { kind: "blocked", message: m.activity_duplicate_seed() };
  if (changes.length) setup.seedOpinionChanges = changes;
  if (additions.length)
    setup.newSeedOpinionList = additions.map(({ content }) => content);
  return { kind: "ready", change: { setup }, summary };
}
