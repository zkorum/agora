import { createContext } from "svelte";

import type { createConfiguredSessionClient } from "./active-session.js";

export const sessionKey = ["active-session"] as const;
export const deviceLogoutStorageKey = "agora:device-logout";

export const [getSessionClient, provideSessionClient] =
  createContext<
    (
      configure: typeof createConfiguredSessionClient,
    ) => ReturnType<typeof createConfiguredSessionClient>
  >();
