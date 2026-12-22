import { useQueryClient } from "@tanstack/svelte-query";
import { onDestroy } from "svelte";
import { SvelteMap, SvelteSet } from "svelte/reactivity";

import { ApiRequestError, hasHttpStatus } from "#lib/api/api-request-error.js";
import { saveComparisonDraft } from "#lib/api/comparison-draft.js";
import {
  clearUnavailableDraftReads,
  refreshDraftOverview,
} from "#lib/api/draft-cache.js";
import {
  confirmDraftSave,
  isDraftAccessDenied,
} from "#lib/api/draft-save-recovery.js";
import { postApiV1ConversationDraftSettingsSave } from "#lib/api/generated/sdk.gen.js";
import {
  type PrioritizingDraft as Read,
  prioritizingDraftKey,
} from "#lib/api/prioritizing-draft.js";
import { prioritizingDraftItems } from "#lib/api/prioritizing-draft-items.js";
import { saveQvDraft } from "#lib/api/qv-draft.js";
import * as m from "#lib/paraglide/messages.js";
import type { DraftReview } from "$logic/agora/draft-edit-comparison.js";
import {
  draftMethod,
  qvDraftVisibility,
} from "$logic/agora/draft-edit-review.js";
import { combineDraftReviews } from "$logic/agora/draft-save-review.js";
import type { EditChoice } from "$logic/shared/compare-edit.js";
import type { PrioritizingDraftRequest } from "$state/agora/draft-save.js";
import {
  type DraftSettingsEdit,
  type DraftSettingsSnapshot,
  getDraftSettingsEdits,
  reviewStagedSettings,
  stageReviewedSettings,
} from "$state/agora/draft-settings.js";
import type { PrioritizingDraftEdit } from "$state/agora/prioritizing-draft-edits.svelte.js";

import {
  type PrioritizingDraftChange as Change,
  prioritizingSettingsBaseline,
  qvSettings,
  rebasePrioritizing,
  reviewPrioritizingEdit,
} from "./prioritizing-draft-review.js";
import { getProjectManagementSession } from "./project-management-session.js";

type Settings = Partial<DraftSettingsSnapshot["settings"]>;
export interface PrioritizingStatementEdit extends PrioritizingDraftEdit {
  removedManual?: readonly { id: string; content: string; index: number }[];
  linked?: {
    revision: number;
    rows: readonly {
      id: string;
      content: string;
      original: string;
      adaptation: boolean;
      removed: boolean;
    }[];
  };
}
type Edit = PrioritizingStatementEdit;
export interface StatementRemoval {
  content: string;
  linked: boolean;
  edited?: boolean;
}
interface Scope {
  key: string;
  settingsKey: string;
  edits: Map<string, Edit>;
  requests: Map<string, PrioritizingDraftRequest>;
}
export function createPrioritizingDraftSave({
  getScope,
  getResult,
  read,
  disabled,
  confirmRemovals,
}: {
  getScope: () => Scope | undefined;
  getResult: () => Read | undefined;
  read: () => Promise<Read | undefined>;
  disabled: () => boolean;
  confirmRemovals: (rows: readonly StatementRemoval[]) => Promise<boolean>;
}) {
  const session = getProjectManagementSession();
  const cache = useQueryClient();
  const preferences = getDraftSettingsEdits();
  const lifetime = new AbortController();
  onDestroy(() => {
    lifetime.abort();
  });
  const scope = $derived(getScope());
  const request = $derived(scope?.requests.get(scope.key));
  const busy = $derived(request?.operation !== undefined);
  const recovery = $derived(request?.kind !== "reading" ? request : undefined);
  const needsCheck = $derived(!!recovery);
  const dirty = $derived(
    !!scope &&
      (scope.edits.has(scope.key) ||
        preferences.has(scope.settingsKey) ||
        needsCheck),
  );
  let feedback = $state.raw<{ key: string; text: string }>();
  interface Changes {
    change?: Change;
    settings?: Settings;
  }
  type Conflict = Extract<DraftReview<Changes>, { kind: "conflict" }>;
  let dialog = $state.raw<{
    review: Conflict;
    itemLabels: ReadonlyMap<string, string>;
    active: () => boolean;
    apply: (choices: ReadonlyMap<string, EditChoice>) => void;
  }>();
  const conflict = $derived(dialog?.active() ? dialog : undefined);
  const locked = $derived(busy || needsCheck || !!conflict);

  function compare({
    current,
    edit,
    kept,
  }: {
    current: Read;
    edit: Edit | undefined;
    kept: DraftSettingsEdit | undefined;
  }) {
    const setup = edit
      ? reviewPrioritizingEdit({ edit, current })
      : { kind: "satisfied" as const };
    // Only an explicit switch can drop approval. If a peer changed the
    // method, keep the missing override visible to the conflict review.
    const choosingComparison =
      (edit?.patch.method !== undefined &&
        edit.patch.method !== "qv" &&
        edit.patch.method !== draftMethod(edit.original.change)) ||
      (setup.kind === "conflict" &&
        setup.conflicts.some(
          (conflict) => conflict.field === "comparisonMethod",
        ));
    return combineDraftReviews<Change, Settings>({
      setup,
      settings: reviewStagedSettings({
        kept: edit?.patch.method === "qv" ? qvSettings(kept) : kept,
        current: choosingComparison
          ? prioritizingSettingsBaseline(current)
          : current,
      }),
    });
  }
  function project({ current, changes }: { current: Read; changes: Changes }) {
    const kept =
      changes.settings &&
      stageReviewedSettings({
        baseline: prioritizingSettingsBaseline(current),
        changes: changes.settings,
      });
    const destination = changes.change?.switchTo;
    const qv = destination
      ? destination === "qv"
      : "allowOpposition" in current.draft.change;
    return {
      edit: changes.change
        ? rebasePrioritizing({ current, change: changes.change })
        : undefined,
      // A conflict choice may have changed the destination since compare().
      kept: qv ? qvSettings(kept) : kept,
    };
  }
  // Preview may use newer peers, but it never advances the opening baseline.
  const preview = $derived.by(() => {
    const current = getResult();
    if (!current || !scope || locked) return;
    const review = compare({
      current,
      edit: scope.edits.get(scope.key),
      kept: preferences.get(scope.settingsKey),
    });
    if (review.kind === "conflict" || review.kind === "blocked") return;
    return project({
      current,
      changes: review.kind === "ready" ? review.changes : {},
    });
  });

  function discard() {
    if (!scope) return;
    scope.edits.delete(scope.key);
    scope.requests.delete(scope.key);
    preferences.delete(scope.settingsKey);
    dialog = undefined;
    feedback = undefined;
  }
  function close(choices?: ReadonlyMap<string, EditChoice>) {
    const pending = conflict;
    dialog = undefined;
    if (choices && pending) pending.apply(choices);
  }
  function saveDisabled() {
    return !getResult() || !dirty || locked || disabled();
  }

  async function submit(checkOnly: boolean) {
    const { userId, client } = session;
    const result = getResult();
    if (
      !userId ||
      !client ||
      !scope ||
      !result ||
      busy ||
      (checkOnly ? !needsCheck : saveDisabled())
    )
      return;
    const { draftSlugId, projectSlugId } = result.draft;
    const { edits, requests, key, settingsKey } = scope;
    let edit = edits.get(key);
    let kept = preferences.get(settingsKey);
    const sameScope = () => {
      if (lifetime.signal.aborted) return false;
      const currentScope = getScope();
      return (
        session.userId === userId &&
        currentScope?.requests === requests &&
        currentScope.key === key &&
        currentScope.settingsKey === settingsKey
      );
    };
    const unchanged = () =>
      sameScope() &&
      edits.get(key) === edit &&
      preferences.get(settingsKey) === kept;
    const fresh = async () => {
      const current = await read();
      if (
        !sameScope() ||
        current?.draft.draftSlugId !== draftSlugId ||
        current.draft.projectSlugId !== projectSlugId
      )
        return;
      return current;
    };
    const tell = (text: string) => {
      feedback = { key: settingsKey, text };
    };
    function removedIds(changes: Changes) {
      return new SvelteSet(
        changes.change?.items?.flatMap((item) =>
          item.kind === "remove" ? [item.draftSeedItemSlugId] : [],
        ),
      );
    }
    function stage({ current, changes }: { current: Read; changes: Changes }) {
      const linked = edit?.linked;
      const removed = removedIds(changes);
      const removedManual = edit?.removedManual?.filter(({ id }) =>
        removed.has(id),
      );
      ({ edit, kept } = project({ current, changes }));
      if (edit && removedManual?.length) edit = { ...edit, removedManual };
      if (linked)
        edit = { ...(edit ?? { original: current.draft, patch: {} }), linked };
      if (edit) edits.set(key, edit);
      else edits.delete(key);
      if (kept) preferences.set(settingsKey, kept);
      else preferences.delete(settingsKey);
      feedback = undefined;
    }
    function reviewCurrent(current: Read) {
      const review = compare({ current, edit, kept });
      if (review.kind === "satisfied" && !edit?.linked) {
        discard();
        tell(m.published_mapping_changes_saved());
      } else if (review.kind === "blocked") {
        tell(
          review.reason === "contact"
            ? m.conversation_settings_contact()
            : m.authoring_action_failed(),
        );
      } else if (review.kind === "conflict") {
        dialog = {
          review,
          active: () => unchanged() && !!getResult(),
          itemLabels: new SvelteMap(
            prioritizingDraftItems(current.draft).map((item) => [
              item.id,
              item.content,
            ]),
          ),
          apply(choices) {
            const resolved = review.resolve(choices);
            if (resolved.kind === "blocked" || resolved.kind === "conflict") {
              tell(m.authoring_action_failed());
              return;
            }
            stage({
              current,
              changes: resolved.kind === "ready" ? resolved.changes : {},
            });
          },
        };
      }
      return review;
    }

    const operation = checkOnly ? "checking" : "saving";
    let running: PrioritizingDraftRequest = recovery
      ? { ...recovery, operation }
      : { kind: "reading", operation: "saving" };
    function transition(next: PrioritizingDraftRequest) {
      running = next;
      requests.set(key, next);
    }
    transition(running);
    feedback = undefined;
    try {
      let send: (() => Promise<unknown>) | undefined;
      const progress = { overviewRefreshed: false };
      if (!checkOnly) {
        const current = await fresh();
        if (!current || !unchanged() || requests.get(key) !== running) return;
        const review = reviewCurrent(current);
        if (review.kind === "blocked" || review.kind === "conflict") return;
        const linked = edit?.linked;
        if (review.kind === "satisfied" && !linked) return;
        if (
          linked &&
          (linked.revision !== current.draft.revision || disabled())
        ) {
          tell(m.mapping_draft_conflict());
          return;
        }
        const changes: Changes = review.kind === "ready" ? review.changes : {};
        const removed = removedIds(changes);
        const snapshots = new SvelteMap(
          edit?.removedManual?.map(({ id, content }) => [id, content]),
        );
        const removedLinked = linked?.rows.filter((row) => row.removed) ?? [];
        const removals = [
          ...prioritizingDraftItems(current.draft)
            .filter(({ id }) => removed.has(id))
            .map(({ id, content }) => {
              const wording = snapshots.get(id) ?? content;
              return {
                content: wording,
                linked: false,
                edited: wording !== content,
              };
            }),
          ...removedLinked.map((row) => ({
            content: row.content,
            linked: true,
            edited: row.adaptation || row.content !== row.original,
          })),
        ];
        if (removals.length) {
          if (
            !(await confirmRemovals(removals)) ||
            !unchanged() ||
            requests.get(key) !== running
          )
            return;
          if (
            getResult()?.draft.revision !== current.draft.revision ||
            disabled()
          ) {
            tell(m.mapping_draft_conflict());
            return;
          }
        }
        const receipt = {
          draftSlugId,
          expectedRevision: current.draft.revision,
          saveId: crypto.randomUUID(),
        };
        const { settings } = changes;
        const change: Change | undefined = changes.change ?? (linked && {});
        const linkedPrioritizingItemEdits = linked?.rows
          .filter((row) => !row.removed && row.content !== row.original)
          .map(({ id, content }) => ({ sourceVersion: id, content }));
        const linkedChanges = {
          ...(linkedPrioritizingItemEdits?.length && {
            linkedPrioritizingItemEdits,
          }),
          ...(removedLinked.length && {
            removedLinkedVersions: removedLinked.map(({ id }) => id),
          }),
        };
        stage({ current, changes });
        transition({ kind: "unconfirmed", operation, receipt });
        send = async () => {
          if (change) {
            const input = {
              cache,
              client,
              projectSlugId,
              getUserId: () =>
                unchanged() && requests.get(key) === running
                  ? userId
                  : undefined,
            };
            const { switchTo, ...patch } = change;
            const body = { ...receipt, ...(settings && { settings }) };
            if (
              switchTo === "qv" ||
              (!switchTo && "allowOpposition" in current.draft.change)
            ) {
              await saveQvDraft({
                ...input,
                body: {
                  ...body,
                  change: {
                    ...patch,
                    ...linkedChanges,
                    switchTo,
                    communityResultsVisibility:
                      patch.communityResultsVisibility &&
                      qvDraftVisibility(patch.communityResultsVisibility),
                  },
                },
              });
            } else {
              await saveComparisonDraft({
                ...input,
                body: {
                  ...body,
                  change: { ...patch, ...linkedChanges, switchTo },
                },
              });
            }
            // Only same-branch Setup-only responses go through cacheSavedDraft.
            progress.overviewRefreshed = !settings && !switchTo;
            return;
          }
          if (!settings) throw new Error("Missing staged settings");
          const { data } = await postApiV1ConversationDraftSettingsSave({
            client,
            body: { ...receipt, settings },
            throwOnError: true,
          });
          if (data.revision !== receipt.expectedRevision + 1)
            throw new ApiRequestError({ kind: "invalid-response" });
        };
      }
      const attempt = requests.get(key);
      if (!attempt || attempt.kind === "reading") return;
      const { receipt } = attempt;
      if (attempt.kind === "unconfirmed") {
        let confirmed: boolean;
        try {
          confirmed = await confirmDraftSave({
            client,
            ...receipt,
            write: send,
            signal: lifetime.signal,
            onReadError(error) {
              if (sameScope()) session.reportSessionError(error);
            },
          });
        } catch (error) {
          if (!unchanged() || requests.get(key) !== attempt) return;
          session.reportSessionError(error);
          if (isDraftAccessDenied(error)) {
            discard();
            clearUnavailableDraftReads({
              cache,
              filters: {
                queryKey: [prioritizingDraftKey, userId, draftSlugId],
              },
            });
            await read();
            return;
          }
          if (!send) return;
          transition({ kind: "reading", operation: "saving" });
          tell(
            hasHttpStatus(error, 409)
              ? m.mapping_draft_conflict()
              : m.authoring_action_failed(),
          );
          if (hasHttpStatus(error, 409)) {
            const latest = await fresh();
            if (latest && unchanged() && requests.get(key) === running)
              reviewCurrent(latest);
          }
          return;
        }
        if (!confirmed || !unchanged() || requests.get(key) !== attempt) return;
        transition({ kind: "refreshing", operation, receipt });
        preferences.delete(settingsKey);
        if (!progress.overviewRefreshed)
          refreshDraftOverview({ cache, userId, projectSlugId });
      }
      const latest = await fresh();
      if (
        latest &&
        latest.draft.revision > receipt.expectedRevision &&
        requests.get(key) === running
      ) {
        edits.delete(key);
        requests.delete(key);
        tell(m.published_mapping_changes_saved());
      }
    } catch (error) {
      if (!sameScope()) return;
      session.reportSessionError(error);
      if (running.kind === "reading") tell(m.authoring_action_failed());
    } finally {
      if (requests.get(key) === running) {
        if (running.kind === "reading") requests.delete(key);
        else requests.set(key, { ...running, operation: undefined });
      }
    }
  }
  return {
    get dirty() {
      return dirty;
    },
    get preview() {
      return preview;
    },
    get recovery() {
      return recovery;
    },
    get locked() {
      return locked;
    },
    get conflict() {
      return conflict;
    },
    get notice() {
      return feedback?.key === scope?.settingsKey ? feedback?.text : undefined;
    },
    edited() {
      feedback = undefined;
    },
    discard,
    close,
    draftSave: {
      save: () => void submit(false),
      operation: () => request?.operation,
      disabled: saveDisabled,
    },
    check: () => void submit(true),
  };
}
