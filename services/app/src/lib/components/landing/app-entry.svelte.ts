import { createContext } from "svelte";

import { beforeNavigate } from "$app/navigation";
import { navigating } from "$app/state";

export const [getAppEntry, provideAppEntry] =
  createContext<ReturnType<typeof createAppEntry>>();

interface AppAction {
  link: HTMLAnchorElement;
  registered: boolean;
}

export function createAppEntry() {
  const clicks = new WeakMap<MouseEvent, AppAction>();
  const navigations = new WeakMap<Promise<void>, AppAction>();
  const opening = $derived(
    navigating.complete ? navigations.get(navigating.complete) : undefined,
  );

  beforeNavigate((navigation) => {
    if (navigation.type !== "link" || navigation.willUnload) return;
    const action = clicks.get(navigation.event);
    if (action) navigations.set(navigation.complete, action);
  });

  function track({
    event,
    registered,
  }: {
    event: MouseEvent;
    registered: boolean;
  }) {
    const link = event.currentTarget;
    if (link instanceof HTMLAnchorElement)
      clicks.set(event, { link, registered });
  }

  return {
    track,
    get pending() {
      return opening?.link;
    },
    get registered() {
      return opening?.registered;
    },
  };
}
