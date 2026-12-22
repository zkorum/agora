import type { PublishedComparisonSetup } from "#lib/api/published-comparison.js";
import type { PublishedQvSetup } from "#lib/api/published-qv.js";
import * as m from "#lib/paraglide/messages.js";
import { prioritizationItemText } from "$logic/agora/prioritization-item.js";
import { getProjectBodyStatus } from "$logic/agora/project-rich-text.js";
import type {
  PublishedConflict,
  PublishedReview,
  PublishedSummary,
} from "$logic/agora/published-activity-review.js";
import { compareEdit, type EditChoice } from "$logic/shared/compare-edit.js";
import { formatExactAmount } from "$logic/shared/format-amount.js";

import { participationIssue } from "../../../../../shared/src/participationRequirements.js";
import { htmlToCountedText } from "../../../../../shared/src/richText.js";
import { normalizePrioritizationItemHtml } from "../../../../../shared/src/richTextHtml.js";
import { getDuplicateSeedOpinionIndexes } from "../../../../../shared/src/seedOpinions.js";
import type { Dto } from "../../../../../shared/src/types/dto.js";
import type { AuthoringContent } from "./conversation-authoring.js";

export type PrioritizationSetup = PublishedComparisonSetup | PublishedQvSetup;
type Save = ReturnType<typeof Dto.savePublishedActivity.parse>;
type ComparisonSetup = NonNullable<
  Extract<Save, { method: "comparisons" }>["setup"]
>;
type QvSetup = NonNullable<Extract<Save, { method: "qv" }>["setup"]>;
type QvItemSet = PublishedQvSetup["itemSet"];
type Statements = AuthoringContent["statements"];
export interface ItemEdit {
  id: string;
  original: string | undefined;
  mine: string | undefined;
}
interface OrderEdit {
  original: string[];
  mine: string[];
}
export interface ItemPlan {
  items: ItemEdit[];
  order?: OrderEdit;
}
export interface PolicyEdit {
  original: boolean;
  mine: boolean;
}
export interface DetailEdit {
  original: string;
  mine: string;
}

export function detailsLocked(setup: PrioritizationSetup) {
  if ("kind" in setup) return setup.titleEditing === "locked";
  // Only a moderation lock applies to both the QV statements and the
  // activity details. Closure and the first ballot lock the statements alone.
  const { editing } = setup.itemSet;
  return !editing.allowed && editing.reason === "not_allowed";
}

export function stageDetail({ original, mine }: DetailEdit) {
  return original === mine ? undefined : { original, mine };
}

function sameOrder({ left, right }: { left: string[]; right: string[] }) {
  return left.length === right.length && left.every((id, i) => right[i] === id);
}

export function planQvItems({
  original,
  statements,
}: {
  original: QvItemSet;
  statements: Statements;
}): ItemPlan {
  const saved = new Map(original.items.map((row) => [row.slugId, row.content]));
  const desired = new Map(statements.map((row) => [row.id, row.content]));
  const items: ItemEdit[] = [];
  for (const [id, mine] of desired) {
    if (
      saved.get(id) !== mine &&
      normalized(saved.get(id)) !== normalized(mine)
    )
      items.push({ id, original: saved.get(id), mine });
  }
  for (const [id, content] of saved) {
    if (!desired.has(id))
      items.push({ id, original: content, mine: undefined });
  }
  // The QV API allocates IDs for additions and appends them after all survivors.
  const before = [...saved.keys()].filter((id) => desired.has(id));
  const mine = [...desired.keys()].filter((id) => saved.has(id));
  return {
    items,
    order: sameOrder({ left: before, right: mine })
      ? undefined
      : { original: before, mine },
  };
}

function survivingOrder({
  saved,
  order,
}: {
  saved: ReadonlyMap<string, unknown>;
  order: OrderEdit;
}) {
  const peers = new Set(order.mine.filter((id) => saved.has(id)));
  const original = order.original.filter((id) => peers.has(id));
  const current = [...saved.keys()].filter((id) => peers.has(id));
  const mine = order.mine.filter((id) => peers.has(id));
  return {
    original,
    current,
    mine,
    decision: compareEdit({ original, current, mine, equals: sameOrder }),
  };
}

// Only move surviving peers. Preserve the slots of concurrent insertions
// and of any deletion the facilitator undid or chose not to apply.
function reorder({ ids, order }: { ids: string[]; order: string[] }) {
  const saved = new Set(ids);
  const moving = new Set(order.filter((id) => saved.has(id)));
  const next = moving.values();
  return ids.map((id) => (moving.has(id) ? (next.next().value ?? id) : id));
}

export function projectItems({
  saved,
  plan,
}: {
  saved: Statements;
  plan: ItemPlan;
}): Statements {
  const rows = new Map(saved.map((row) => [row.id, row.content]));
  for (const { id, original, mine } of plan.items) {
    if (mine === undefined) rows.delete(id);
    else if (
      original === undefined ||
      (rows.has(id) && normalized(rows.get(id)) !== normalized(mine))
    )
      rows.set(id, mine);
  }
  const ids = [...rows.keys()];
  const move = plan.order && survivingOrder({ saved: rows, order: plan.order });
  const order =
    move && move.decision !== "current"
      ? reorder({ ids, order: move.mine })
      : ids;
  return order.flatMap((id) => {
    const content = rows.get(id);
    return content === undefined ? [] : [{ id, content }];
  });
}

export function qvLockMessage(editing: QvItemSet["editing"]) {
  if (editing.allowed) return;
  if (editing.reason === "participation_started")
    return m.qv_authoring_items_locked();
  if (editing.reason === "closed") return m.authoring_closed_content();
  return m.mapping_draft_statement_refused();
}

export function itemLabel({ original, mine }: ItemEdit) {
  if (original === undefined) return m.authoring_add_statement();
  if (mine === undefined) return m.authoring_delete_statement();
  return m.authoring_edit_statement();
}

export function orderLabel() {
  return `${m.authoring_seed_items()} · ${m.project_order_button()}`;
}

function display(content: string | undefined) {
  return content === undefined ? "" : prioritizationItemText(content);
}

function normalized(content: string | undefined) {
  return content === undefined
    ? undefined
    : normalizePrioritizationItemHtml(content);
}

function onOff(value: boolean | undefined) {
  if (value === undefined) return m.published_comparison_vote_only();
  return value
    ? m.project_create_dynamic_translation_on()
    : m.project_create_dynamic_translation_off();
}

export type UndoItem = ItemEdit | "policy" | "order";
export type UndoTarget = UndoItem | "title" | "body";

/** Rebuild the exact write from the fresh authorized read. A conflict
 * choice never modifies the staged inputs or bypasses a new lock. */
export function reviewPrioritizationSetup({
  setup,
  title,
  body,
  policy,
  plan,
  undo,
}: {
  setup: PrioritizationSetup;
  title?: DetailEdit;
  body?: DetailEdit;
  policy?: PolicyEdit;
  plan: ItemPlan;
  undo: (edit: UndoTarget) => void;
}): PublishedReview {
  const saved =
    "kind" in setup
      ? setup.seedItems.map(({ itemSlugId: id, ...item }) => ({
          id,
          ...item,
        }))
      : setup.itemSet.items.map(({ slugId: id, ...item }) => ({
          id,
          ...item,
          wordingRanked: false,
        }));
  const latest = new Map(saved.map((row) => [row.id, row]));
  const lock =
    "itemSet" in setup
      ? qvLockMessage(setup.itemSet.editing)
      : !setup.canManageSeedItems
        ? m.mapping_draft_statement_refused()
        : undefined;
  const wordingLock =
    "kind" in setup && setup.isClosed
      ? m.authoring_closed_content()
      : undefined;

  function resolve(choices: ReadonlyMap<string, EditChoice>): PublishedReview {
    const conflicts: PublishedConflict[] = [];
    const summary: PublishedSummary[] = [];
    const comparisons: NonNullable<ComparisonSetup["changes"]> = [];
    const changes: NonNullable<QvSetup["itemSet"]>["changes"] = [];
    const accepted: ItemEdit[] = [];

    function keepMine({
      decision,
      target,
      ...field
    }: PublishedConflict & {
      decision: ReturnType<typeof compareEdit>;
      target: UndoTarget;
    }) {
      if (decision === "current") return false;
      if (decision === "conflict" || field.mineUnavailable) {
        const choice = choices.get(field.key);
        if (choice === "current") return false;
        if (choice !== "mine" || field.mineUnavailable) {
          conflicts.push(field);
          return false;
        }
      }
      summary.push({
        key: field.key,
        label: field.label,
        before: field.current,
        after: field.mine,
        undo: () => {
          undo(target);
        },
      });
      return true;
    }

    const mineUnavailable = detailsLocked(setup)
      ? m.published_mapping_title_locked()
      : undefined;
    const useTitle =
      title &&
      keepMine({
        key: "title",
        target: "title",
        label: m.conversation_settings_name(),
        ...title,
        current: setup.conversationTitle,
        decision: compareEdit({ ...title, current: setup.conversationTitle }),
        mineUnavailable,
      });
    const currentBody = setup.conversationBody ?? "";
    const useBody =
      body &&
      keepMine({
        key: "body",
        target: "body",
        label: m.conversation_settings_description(),
        original: htmlToCountedText(body.original),
        current: htmlToCountedText(currentBody),
        mine: htmlToCountedText(body.mine),
        decision: compareEdit({
          ...body,
          current: getProjectBodyStatus(currentBody).html,
        }),
        mineUnavailable,
      });
    // Both fields share a source version. Send the freshly read sibling,
    // never the opening value of a field the facilitator didn't change.
    const content =
      useTitle || useBody
        ? {
            expectedSourceVersion: setup.sourceVersion,
            conversationTitle: useTitle ? title.mine : setup.conversationTitle,
            conversationBody: useBody
              ? body.mine || null
              : (setup.conversationBody ?? null),
          }
        : undefined;

    if ("kind" in setup && policy) {
      const { original, mine } = policy;
      const settings = setup.participantStatements;
      const current = settings.supported ? settings.enabled : undefined;
      if (
        keepMine({
          key: "policy",
          target: "policy",
          label: m.conversation_settings_allow_opinions(),
          decision: compareEdit({ original, current, mine }),
          original: onOff(original),
          current: onOff(current),
          mine: onOff(mine),
          mineUnavailable: !settings.supported
            ? m.published_comparison_vote_only()
            : !setup.canChangeParticipantStatements
              ? m.published_mapping_title_locked()
              : undefined,
        }) &&
        current !== undefined
      ) {
        comparisons.push({
          action: "set_policy",
          enabled: mine,
          expectedEnabled: current,
        });
      }
    }

    for (const edit of plan.items) {
      const { id, original, mine } = edit;
      const row = latest.get(id);
      const current = row?.content;
      const missingOrReused = (original === undefined) !== (row === undefined);
      let unavailable = lock;
      if (missingOrReused) unavailable = m.mapping_draft_statement_refused();
      else if (mine !== undefined) {
        if (wordingLock) unavailable = wordingLock;
        else if (row?.wordingRanked)
          unavailable = m.published_comparison_wording_ranked();
      }
      if (
        !keepMine({
          key: `item:${id}`,
          target: edit,
          label: itemLabel(edit),
          decision: compareEdit({
            original: normalized(original),
            current: normalized(current),
            mine: normalized(mine),
          }),
          original: display(original),
          current: display(current),
          mine: display(mine),
          mineUnavailable: unavailable,
        })
      )
        continue;
      accepted.push(edit);
      if ("kind" in setup) {
        if (!row && mine !== undefined)
          comparisons.push({ action: "add", itemSlugId: id, content: mine });
        else if (row) {
          const target = { itemSlugId: id, sourceVersion: row.sourceVersion };
          comparisons.push(
            mine === undefined
              ? { ...target, action: "remove" }
              : { ...target, action: "edit", content: mine },
          );
        }
      } else if (!row && mine !== undefined)
        changes.push({ action: "add", content: { content: mine } });
      else if (row) {
        const target = { slugId: id, sourceVersion: row.sourceVersion };
        changes.push(
          mine === undefined
            ? { ...target, action: "delete" }
            : { ...target, action: "edit", content: { content: mine } },
        );
      }
    }

    let order: string[] | undefined;
    if (plan.order && "itemSet" in setup) {
      const { original, current, mine, decision } = survivingOrder({
        saved: latest,
        order: plan.order,
      });
      const describe = (ids: string[]) =>
        ids
          .map(
            (id, i) =>
              `${formatExactAmount(i + 1)}. ${display(latest.get(id)?.content)}`,
          )
          .join("\n");
      if (
        keepMine({
          key: "order",
          target: "order",
          label: orderLabel(),
          decision,
          original: describe(original),
          current: describe(current),
          mine: describe(mine),
          mineUnavailable: lock,
        })
      ) {
        const removed = new Set(
          accepted
            .filter((edit) => edit.mine === undefined)
            .map((edit) => edit.id),
        );
        order = reorder({
          ids: [...latest.keys()].filter((id) => !removed.has(id)),
          order: mine,
        });
      }
    }

    if (conflicts.length) return { kind: "conflict", conflicts, resolve };
    if (!summary.length) return { kind: "satisfied" };
    if (content && !comparisons.length && !changes.length && !order)
      return { kind: "ready", change: { setup: { content } }, summary };
    // Validate the final set, not intermediate edits. A conflict choice or
    // Undo may have restored a row another edit was replacing.
    const replaced = new Set(accepted.map((edit) => edit.id));
    const remaining = saved.filter((row) => !replaced.has(row.id));
    const opinions = accepted.flatMap(({ mine }, index) =>
      mine === undefined ? [] : [{ index, plainText: display(mine) }],
    );
    if (
      opinions.length &&
      getDuplicateSeedOpinionIndexes({
        opinions,
        existingOpinions: remaining.map((row) => display(row.content)),
      }).length
    )
      return { kind: "blocked", message: m.activity_duplicate_seed() };
    const details = content ? { content } : {};
    if ("kind" in setup)
      return {
        kind: "ready",
        change: { setup: { ...details, changes: comparisons } },
        summary,
      };
    if (
      participationIssue({
        method: "qv",
        count: remaining.length + opinions.length,
        allowSubmissions: false,
      })
    )
      return { kind: "blocked", message: m.authoring_qv_min() };
    const itemSet = {
      expectedRevision: setup.itemSet.revision,
      changes,
      order,
    };
    return {
      kind: "ready",
      change: { setup: { ...details, itemSet } },
      summary,
    };
  }
  return resolve(new Map());
}
