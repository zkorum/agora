import type { PostApiV1ConversationManagementGatheringSeedReadResponse } from "#lib/api/generated/types.gen.js";
import type {
  ManagedGatheringResponse,
  ManagedGatheringSeedChange,
  PublishedGatheringSetup,
} from "#lib/api/published-gathering.js";
import * as m from "#lib/paraglide/messages.js";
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
import { formatExactAmount } from "$logic/shared/format-amount.js";

import { createGatheringAnswerParser } from "../../../../../shared/src/gathering.js";
import { htmlToCountedText } from "../../../../../shared/src/richText.js";
import { normalizeUserRichTextHtml } from "../../../../../shared/src/richTextHtml.js";
import { MAX_SEED_OPINIONS_PER_SUBMISSION } from "../../../../../shared/src/seedOpinions.js";
import type { Dto } from "../../../../../shared/src/types/dto.js";

type SetupChange = NonNullable<
  Extract<
    ReturnType<typeof Dto.savePublishedActivity.parse>,
    { method: "gathering" }
  >["setup"]
>;
type Answers = ManagedGatheringResponse["answers"];
type Original = Pick<ManagedGatheringResponse, "sourceVersion" | "answers">;
export type GatheringSeedEdit = { responseSlugId: string } & (
  | { original?: never; answers: Answers }
  | { original: Original; answers: Answers | undefined }
);
export const seedEditLimit = 2 * MAX_SEED_OPINIONS_PER_SUBMISSION;

export function seedChange({
  original,
  answers,
  responseSlugId,
}: GatheringSeedEdit): Omit<ManagedGatheringSeedChange, "conversationSlugId"> {
  if (!original) return { responseSlugId, change: { action: "add", answers } };
  const expectedSourceVersion = original.sourceVersion;
  return {
    responseSlugId,
    change: answers
      ? { action: "edit", expectedSourceVersion, answers }
      : { action: "remove", expectedSourceVersion },
  };
}

export type StagedValue<T> = Pick<EditValues<T>, "original" | "mine">;
export function stageValue<T>(value: StagedValue<T>) {
  return value.original === value.mine ? undefined : value;
}

export function equalAnswers({
  left,
  right,
}: {
  left: Answers | undefined;
  right: Answers | undefined;
}) {
  if (!left || !right) return left === right;
  const values = new Map(right.map(({ fieldId, value }) => [fieldId, value]));
  return (
    left.length === right.length &&
    left.every(({ fieldId, value }) => values.get(fieldId) === value)
  );
}

export interface ReviewedSeed {
  staged: GatheringSeedEdit;
  read: PostApiV1ConversationManagementGatheringSeedReadResponse;
}

/** Freeze the authorized snapshots for this review. A choice can select a
 * complete response, never part of a version or a replacement for a deleted ID. */
export function reviewPublishedGathering({
  current,
  title,
  body,
  admission,
  seeds,
  undo,
}: {
  current: PublishedGatheringSetup;
  title: StagedValue<string> | undefined;
  body: StagedValue<string> | undefined;
  admission: StagedValue<boolean> | undefined;
  seeds: readonly ReviewedSeed[];
  undo: (key: string) => void;
}): PublishedReview {
  const parse = createGatheringAnswerParser(current.responseFormat);
  function describe(answers: Answers | undefined) {
    if (!answers) return "";
    return current.responseFormat
      .map(({ fieldId, label }) => {
        const answer =
          answers.find((item) => item.fieldId === fieldId)?.value ?? "";
        return `${label}: ${answer === "" ? m.editor_conflict_empty() : answer}`;
      })
      .join("\n");
  }
  function review(choices?: ReadonlyMap<string, EditChoice>): PublishedReview {
    const setup: SetupChange = {};
    const conflicts: PublishedConflict[] = [];
    const summary: PublishedSummary[] = [];
    function keep<T>({
      key,
      label,
      values,
      display,
      equals,
      mineUnavailable,
    }: {
      key: string;
      label: string;
      values: EditValues<T>;
      display: (value: T) => string;
      equals?: (pair: { left: T; right: T }) => boolean;
      mineUnavailable?: string;
    }) {
      const decision = compareEdit({ ...values, equals });
      if (decision === "current" && !mineUnavailable) return false;
      const before = display(values.current);
      const after = display(values.mine);
      if (decision === "conflict" || mineUnavailable) {
        const choice = choices?.get(key);
        if (choice === "current") return false;
        if (choice !== "mine" || mineUnavailable) {
          conflicts.push({
            key,
            label,
            original: display(values.original),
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
          undo(key);
        },
      });
      return true;
    }

    const useTitle =
      title &&
      keep({
        key: "title",
        label: m.conversation_settings_name(),
        values: { ...title, current: current.conversationTitle },
        display: (value) => value,
      });
    const useBody =
      body &&
      keep({
        key: "body",
        label: m.conversation_settings_description(),
        values: { ...body, current: current.conversationBody ?? "" },
        display: htmlToCountedText,
        equals: ({ left, right }) =>
          normalizeUserRichTextHtml(left) === normalizeUserRichTextHtml(right),
      });
    // The content endpoint replaces both siblings under one version.
    if (useTitle || useBody) {
      setup.content = {
        expectedSourceVersion: current.sourceVersion,
        conversationTitle: useTitle ? title.mine : current.conversationTitle,
        conversationBody: useBody
          ? body.mine || null
          : (current.conversationBody ?? null),
      };
    }
    if (
      admission &&
      keep({
        key: "admission",
        label: m.conversation_settings_allow_responses(),
        values: { ...admission, current: current.allowNewResponses },
        display: (value) =>
          value
            ? m.project_create_dynamic_translation_on()
            : m.project_create_dynamic_translation_off(),
      })
    ) {
      setup.admission = {
        expected: current.allowNewResponses,
        allowNewResponses: admission.mine,
      };
    }
    for (const [index, { staged, read }] of seeds.entries()) {
      const { original, answers, responseSlugId } = staged;
      const latest = read.kind === "seed" ? read.response : undefined;
      if (!answers && read.kind === "removed") continue;
      const values = {
        original: original && parse(original.answers),
        current: latest && parse(latest.answers),
        mine: answers && parse(answers),
      };
      const unavailable = original ? !latest : read.kind !== "missing";
      if (
        !unavailable &&
        current.isClosed &&
        values.mine &&
        equalAnswers({ left: values.current, right: values.mine })
      )
        continue;
      const action = !original
        ? m.authoring_add_response()
        : answers
          ? m.authoring_edit_response()
          : m.gathering_seed_remove();
      if (
        !keep({
          key: `seed:${responseSlugId}`,
          label: `${action} · ${formatExactAmount(index + 1)}`,
          values,
          display: describe,
          equals: equalAnswers,
          mineUnavailable: unavailable
            ? m.published_comparison_stale_edit()
            : current.isClosed && answers
              ? m.participant_activity_closed()
              : undefined,
        })
      )
        continue;
      const seed = !original
        ? staged
        : latest && { responseSlugId, original: latest, answers };
      if (!seed)
        return {
          kind: "blocked",
          message: m.published_comparison_stale_edit(),
        };
      (setup.seeds ??= []).push(seedChange(seed));
    }
    if (conflicts.length)
      return { kind: "conflict", conflicts, resolve: review };
    return summary.length
      ? { kind: "ready", change: { setup }, summary }
      : { kind: "satisfied" };
  }
  return review();
}
