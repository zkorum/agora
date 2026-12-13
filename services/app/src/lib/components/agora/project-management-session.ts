import { createContext } from "svelte";

import type { createConfiguredSessionClient } from "#lib/api/active-session.js";

export const [getProjectManagementSession, provideProjectManagementSession] =
  createContext<{
    readonly client: ReturnType<typeof createConfiguredSessionClient>;
    readonly identityStatus: "checking" | "ready" | "unavailable";
    readonly userId: string | undefined;
    readonly isGuest: boolean;
    readonly username: string | undefined;
    readonly resumeSubscription: boolean;
    dismissSubscription: () => void;
    readonly reportSessionError: (error: unknown) => void;
  }>();
