import { createContext } from "svelte";

export const [getLandingSession, provideLandingSession] = createContext<{
  readonly registered: boolean | undefined;
}>();
