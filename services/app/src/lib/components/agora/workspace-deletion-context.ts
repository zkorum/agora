import { createContext } from "svelte";

import type { DeletionTarget } from "#lib/api/workspace-deletion.js";

export const [getDeletionDialog, provideDeletionDialog] = createContext<{
  open: (target: DeletionTarget) => void;
}>();
