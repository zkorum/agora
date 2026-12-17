import { spyOn } from "storybook/test";
import { readable } from "svelte/store";

import { contentAuthorClock } from "$ui/agora/content-author-clock.js";

export const bylineFixtureTime = Date.UTC(2026, 11, 1, 12);

export function useBylineFixtureTime() {
  const clock = spyOn(contentAuthorClock, "subscribe").mockImplementation(
    readable<number | undefined>(bylineFixtureTime).subscribe,
  );
  return () => {
    clock.mockRestore();
  };
}
