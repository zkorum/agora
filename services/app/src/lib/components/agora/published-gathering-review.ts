import type { PublishedGatheringSetup } from "#lib/api/published-gathering.js";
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

import { htmlToCountedText } from "../../../../../shared/src/richText.js";
import { normalizeUserRichTextHtml } from "../../../../../shared/src/richTextHtml.js";
import type { Dto } from "../../../../../shared/src/types/dto.js";

type SetupChange = NonNullable<
  Extract<
    ReturnType<typeof Dto.savePublishedActivity.parse>,
    { method: "gathering" }
  >["setup"]
>;

export type StagedValue<T> = Pick<EditValues<T>, "original" | "mine">;
export function stageValue<T>(value: StagedValue<T>) {
  return value.original === value.mine ? undefined : value;
}

export function reviewPublishedGathering({
  current,
  title,
  body,
  admission,
  undo,
}: {
  current: PublishedGatheringSetup;
  title: StagedValue<string> | undefined;
  body: StagedValue<string> | undefined;
  admission: StagedValue<boolean> | undefined;
  undo: (key: string) => void;
}): PublishedReview {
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
    }: {
      key: string;
      label: string;
      values: EditValues<T>;
      display: (value: T) => string;
      equals?: (pair: { left: T; right: T }) => boolean;
    }) {
      const decision = compareEdit({ ...values, equals });
      if (decision === "current") return false;
      const before = display(values.current);
      const after = display(values.mine);
      if (decision === "conflict") {
        const choice = choices?.get(key);
        if (choice === "current") return false;
        if (choice !== "mine") {
          conflicts.push({
            key,
            label,
            original: display(values.original),
            current: before,
            mine: after,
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
      current.gatheringMode === "amend" &&
      admission &&
      keep({
        key: "admission",
        label: m.gathering_additional_participants(),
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
    if (conflicts.length)
      return { kind: "conflict", conflicts, resolve: review };
    return summary.length
      ? { kind: "ready", change: { setup }, summary }
      : { kind: "satisfied" };
  }
  return review();
}
