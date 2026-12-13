import { createContext } from "svelte";

import type { ParticipationEntry } from "#lib/api/participation-onboarding.js";

// Each method mounts its own Analysis tabs under the activity's one gate.
export const [getSurveyEntry, setSurveyEntry] =
  createContext<() => ParticipationEntry | undefined>();
