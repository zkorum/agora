import { readable } from "svelte/store";

// All mounted bylines share one interval; SSR has no client-local time.
export const contentAuthorClock = readable<number | undefined>(
  undefined,
  (set) => {
    if (typeof window === "undefined") return;
    const update = () => {
      set(Date.now());
    };
    const initial = window.setTimeout(update, 0);
    const interval = window.setInterval(update, 30_000);
    return () => {
      window.clearTimeout(initial);
      window.clearInterval(interval);
    };
  },
);
