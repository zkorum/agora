import { createContext, tick, untrack } from "svelte";

import { afterNavigate, type BeforeNavigate } from "$app/navigation";
import { page } from "$app/state";
import {
  type DialogHistory,
  provideDialogHistory,
  type TrackedDialogVisit,
} from "$ui/shared/dialog-views.js";

import { previousWorkspaceEntryMatches } from "./workspace-history.js";

const [getDialogNavigation, setDialogNavigation] =
  createContext<(navigation: BeforeNavigate) => boolean>();
export { getDialogNavigation };

/** The editor owns the draft. History only selects a view of the mounted flow. */
export function setupDialogHistory(pushVisit: (id: string) => Promise<void>) {
  const visits = new Map<
    string,
    { parent: string | undefined; visit: TrackedDialogVisit }
  >();
  const forward = new Map<string, { owner: string; reopen: () => void }>();
  const closing = new Map<string, (() => void) | undefined>();
  let restoring: { id: string; parent: string | undefined } | undefined;
  let current: string | undefined;
  let resumeAfterPop: (() => void) | undefined;
  let afterClose: (() => void) | undefined;
  let pushing: string | undefined;

  async function push(id: string) {
    pushing = id;
    try {
      await pushVisit(id);
    } catch {
      // A superseding navigation can cancel the push. Local Back still works.
      visits.delete(id);
    } finally {
      if (pushing === id) pushing = undefined;
      flushClosedViews();
    }
  }

  // Closing from a preview can unmount both the step and its editor in
  // one update. Consume contiguous entries together before closing the host.
  function flushClosedViews() {
    if (pushing || resumeAfterPop || !closing.size) return;
    const href = (page.shallow?.url ?? page.url).href;
    let id = page.state.dialogVisit;
    let distance = 0;
    while (
      id &&
      closing.has(id) &&
      previousWorkspaceEntryMatches({
        matches: (url) => url.href === href,
        distance: distance + 1,
        fallback: true,
      })
    ) {
      distance++;
      id = visits.get(id)?.parent;
    }
    const callbacks = [...closing.values()];
    for (const key of closing.keys()) visits.delete(key);
    closing.clear();
    function resume() {
      for (const callback of callbacks) callback?.();
      const next = afterClose;
      afterClose = undefined;
      next?.();
    }
    if (!distance) {
      resume();
      return;
    }
    resumeAfterPop = resume;
    history.go(-distance);
  }

  const track: DialogHistory["track"] = (visit) => {
    const { id, parent } = restoring ?? {
      id: crypto.randomUUID(),
      parent: current,
    };
    visits.set(id, { parent, visit });
    if (restoring) {
      restoring = undefined;
      forward.delete(id);
    } else {
      forward.clear();
      untrack(() => void push(id));
    }
    return (resume) => {
      if (!visits.has(id)) {
        resume?.();
        return;
      }
      closing.set(id, resume);
      queueMicrotask(flushClosedViews);
    };
  };
  provideDialogHistory({
    track,
    forget(owner) {
      for (const [id, entry] of forward) {
        if (entry.owner === owner) forward.delete(id);
      }
    },
  });

  afterNavigate(({ shallow }) => {
    if (shallow) return;
    forward.clear();
    visits.clear();
    closing.clear();
    resumeAfterPop = undefined;
    afterClose = undefined;
    current = undefined;
  });

  async function clearRestore(id: string) {
    await tick();
    if (restoring?.id === id) restoring = undefined;
  }

  // SvelteKit shallow pops update page.state without running navigation hooks.
  function sync(id: string | undefined) {
    if (current === id) return;
    const previous = current;
    current = id;
    if (resumeAfterPop) {
      const resume = resumeAfterPop;
      resumeAfterPop = undefined;
      resume();
      flushClosedViews();
      return;
    }
    const reopen = id && forward.get(id)?.reopen;
    if (id && reopen) {
      restoring = { id, parent: previous };
      reopen();
      void clearRestore(id);
      return;
    }
    if (!previous || (pushing && id === pushing)) return;
    const entry = visits.get(previous);
    if (!entry || entry.parent !== id) return;
    const { visit } = entry;
    if (visit.guarded?.()) {
      // Restore the guarded entry before showing a save/discard decision.
      resumeAfterPop = visit.dismiss;
      history.forward();
    } else {
      if (visit.reopen)
        forward.set(previous, { owner: visit.owner, reopen: visit.reopen });
      visits.delete(previous);
      visit.dismiss();
    }
  }

  setDialogNavigation(
    (navigation) =>
      !!pushing &&
      navigation.shallow &&
      navigation.type === "goto" &&
      navigation.from?.url.href === navigation.to?.url.href,
  );
  return {
    observe: () => {
      const id = page.state.dialogVisit;
      untrack(() => {
        sync(id);
      });
    },
    // A redirect after sign-in must not race the code step's asynchronous pop.
    async afterDismiss(callback: () => void) {
      await tick();
      if (closing.size || resumeAfterPop) afterClose = callback;
      else callback();
    },
  };
}
