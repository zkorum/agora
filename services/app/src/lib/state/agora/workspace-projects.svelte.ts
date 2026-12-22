import { createContext } from "svelte";
import { SvelteMap } from "svelte/reactivity";

import type { QvEdits } from "#lib/api/qv-ballot.js";

import { createParticipationHistory } from "./participation-history.svelte.js";

export type ParticipantOwner =
  | {
      userId: undefined;
      accountStatus: "visitor" | "signed-out";
    }
  | {
      userId: string;
      accountStatus: "guest" | "signed-in";
    };

function createParticipantSession(
  owner: ParticipantOwner = { userId: undefined, accountStatus: "visitor" },
) {
  return {
    owner,
    qvEdits: new SvelteMap<string, QvEdits>(),
  };
}

const [getWorkspaceProjects, setWorkspaceProjects] = createContext<{
  readonly participantSession: ReturnType<typeof createParticipantSession>;
  readonly participationHistory: ReturnType<
    typeof createParticipationHistory
  >["current"];
}>();

export { getWorkspaceProjects };

export function provideParticipantState({
  owner,
  scope,
}: {
  owner: () => ParticipantOwner | undefined;
  scope: Parameters<typeof createParticipationHistory>[0]["scope"];
}) {
  const session = $derived(createParticipantSession(owner()));
  const history = createParticipationHistory({ scope });
  return setWorkspaceProjects({
    get participationHistory() {
      return history.current;
    },
    get participantSession() {
      return session;
    },
  });
}
