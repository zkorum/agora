import { createContext } from "svelte";

import { beforeNavigate } from "$app/navigation";
import { navigating } from "$app/state";

export const [getAppEntry, provideAppEntry] =
  createContext<ReturnType<typeof createAppEntry>>();

type AppAction = "login" | "signup" | "open";

export function createAppEntry() {
  const clicks = new WeakMap<MouseEvent, AppAction>();
  const navigations = new WeakMap<Promise<void>, AppAction>();
  const pending = $derived(
    navigating.complete ? navigations.get(navigating.complete) : undefined,
  );

  beforeNavigate((navigation) => {
    if (navigation.type !== "link" || navigation.willUnload) return;
    const action = clicks.get(navigation.event);
    if (action) navigations.set(navigation.complete, action);
  });

  return {
    track({ event, action }: { event: MouseEvent; action: AppAction }) {
      clicks.set(event, action);
    },
    get pending() {
      return pending;
    },
    get registered() {
      return pending === undefined ? undefined : pending === "open";
    },
  };
}
