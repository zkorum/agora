import { onMount } from "svelte";

type Layout = "grid" | "list";

/** Only the display preference is remembered, never the collection or its search. */
export function createCollectionLayout(
  scope:
    | "projects"
    | "my-organizations"
    | "history-activities"
    | "history-projects"
    | "explore"
    | "explore-organization",
) {
  const key = `agora:collection-layout:${scope}`;
  let value = $state<Layout>("grid");
  onMount(() => {
    try {
      if (window.localStorage.getItem(key) === "list") value = "list";
    } catch {
      /* Storage is optional. */
    }
  });
  return {
    get value() {
      return value;
    },
    set: (next: Layout) => {
      value = next;
      try {
        window.localStorage.setItem(key, next);
      } catch {
        /* Keep the current view when browser storage is unavailable. */
      }
    },
  };
}
