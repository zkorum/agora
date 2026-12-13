import { useQueryClient } from "@tanstack/svelte-query";
import { onDestroy } from "svelte";
import { SvelteMap } from "svelte/reactivity";

import { ApiRequestError, hasHttpStatus } from "#lib/api/api-request-error.js";
import {
  clearUnavailableDraftReads,
  type DraftWrite,
  refreshDraftOverview,
} from "#lib/api/draft-cache.js";
import { confirmDraftSave } from "#lib/api/draft-save-recovery.js";
import { postApiV1ConversationDraftSettingsSave } from "#lib/api/generated/sdk.gen.js";
import { prioritizingDraftItems } from "#lib/api/prioritizing-draft-items.js";
import * as m from "#lib/paraglide/messages.js";
import type { DraftReview } from "$logic/agora/draft-edit-comparison.js";
import { combineDraftReviews } from "$logic/agora/draft-save-review.js";
import type { EditChoice } from "$logic/shared/compare-edit.js";
import {
  type DraftSettingsEdit,
  type DraftSettingsSnapshot,
  getDraftSettingsEdits,
  reviewStagedSettings,
  stageReviewedSettings,
} from "$state/agora/draft-settings.js";
import type {
  DraftSaveReceipt,
  PrioritizingDraftRequest,
} from "$state/agora/prioritizing-draft-save.js";

import { getProjectManagementSession } from "./project-management-session.js";

type Settings = Partial<DraftSettingsSnapshot["settings"]>;
interface Scope<Edit> {
  key: string;
  settingsKey: string;
  edits: Map<string, Edit>;
  requests: Map<string, PrioritizingDraftRequest>;
}
type Snapshot = DraftSettingsSnapshot & {
  draft: Parameters<typeof prioritizingDraftItems>[0];
};

/** The header's Save is the only entry point allowed to start a write.
 * Conflict choices stage a new baseline. Check again has only a receipt. */
export function createPrioritizingDraftSave<
  Read extends Snapshot,
  Edit,
  Change,
>({
  queryKey,
  getScope,
  getResult,
  read,
  disabled,
  reviewSetup,
  rebase,
  write,
}: {
  queryKey: string;
  getScope: () => Scope<Edit> | undefined;
  getResult: () => Read | undefined;
  read: () => Promise<Read | undefined>;
  disabled: () => boolean;
  reviewSetup: (input: { edit: Edit; current: Read }) => DraftReview<Change>;
  rebase: (input: { current: Read; change: Change }) => Edit;
  write: (
    input: DraftWrite & {
      projectManagementSlugId: string;
      body: DraftSaveReceipt & { change: Change; settings?: Settings };
    },
  ) => Promise<unknown>;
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
  const busy = $derived(request?.busy === true);
  const needsCheck = $derived(
    request !== undefined && request.kind !== "reading",
  );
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
    return combineDraftReviews<Change, Settings>({
      setup: edit ? reviewSetup({ edit, current }) : { kind: "satisfied" },
      settings: reviewStagedSettings({ kept, current }),
    });
  }
  function project({ current, changes }: { current: Read; changes: Changes }) {
    return {
      edit: changes.change
        ? rebase({ current, change: changes.change })
        : undefined,
      kept:
        changes.settings &&
        stageReviewedSettings({ baseline: current, changes: changes.settings }),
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
    const { draftSlugId, projectManagementSlugId } = result.draft;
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
        !current ||
        current.draft.draftSlugId !== draftSlugId ||
        current.draft.projectManagementSlugId !== projectManagementSlugId
      )
        return;
      return current;
    };
    const tell = (text: string) => {
      feedback = { key: settingsKey, text };
    };
    function stage({ current, changes }: { current: Read; changes: Changes }) {
      ({ edit, kept } = project({ current, changes }));
      if (edit) edits.set(key, edit);
      else edits.delete(key);
      if (kept) preferences.set(settingsKey, kept);
      else preferences.delete(settingsKey);
      feedback = undefined;
    }
    function reviewCurrent(current: Read) {
      const review = compare({ current, edit, kept });
      if (review.kind === "satisfied") {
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

    const previous = request;
    let running: PrioritizingDraftRequest = previous
      ? { ...previous, busy: true }
      : { kind: "reading", busy: true };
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
        if (review.kind !== "ready") return;
        const receipt = {
          draftSlugId,
          expectedRevision: review.expectedRevision,
          saveId: crypto.randomUUID(),
        };
        const { change, settings } = review.changes;
        // Freeze exactly the remaining edits. In particular, if a proposed
        // insertion already exists, a later 409 followed by its deletion
        // must never turn it back into a pending insertion.
        stage({ current, changes: review.changes });
        transition({ kind: "unconfirmed", busy: true, receipt });
        send = async () => {
          if (change) {
            await write({
              cache,
              client,
              projectManagementSlugId,
              getUserId: () =>
                unchanged() && requests.get(key) === running
                  ? userId
                  : undefined,
              body: { ...receipt, change, ...(settings && { settings }) },
            });
            // Setup-only responses go through cacheSavedDraft.
            progress.overviewRefreshed = !settings;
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
        let denied = false;
        let confirmed;
        try {
          confirmed = await confirmDraftSave({
            client,
            ...receipt,
            write: send,
            signal: lifetime.signal,
            onReadError(error) {
              if (!sameScope()) return;
              session.reportSessionError(error);
              denied = hasHttpStatus(error, [401, 403, 404]);
            },
          });
        } catch (error) {
          if (!unchanged() || requests.get(key) !== attempt) return;
          if (hasHttpStatus(error, [401, 403, 404])) denied = true;
          else {
            session.reportSessionError(error);
            if (!send) return;
            transition({ kind: "reading", busy: true });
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
        }
        if (!unchanged() || requests.get(key) !== attempt) return;
        if (denied) {
          discard();
          clearUnavailableDraftReads({
            cache,
            filters: { queryKey: [queryKey, userId, draftSlugId] },
          });
          await read();
          return;
        }
        if (!confirmed) return;
        transition({ kind: "refreshing", busy: true, receipt });
        preferences.delete(settingsKey);
        if (!progress.overviewRefreshed)
          refreshDraftOverview({ cache, userId, projectManagementSlugId });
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
        else requests.set(key, { ...running, busy: false });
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
    get refreshing() {
      return request?.kind === "refreshing";
    },
    get busy() {
      return busy;
    },
    get locked() {
      return locked;
    },
    get needsCheck() {
      return needsCheck && !busy;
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
      busy: () => busy,
      disabled: saveDisabled,
    },
    check: () => void submit(true),
  };
}
