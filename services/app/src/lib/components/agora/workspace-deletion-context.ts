import { createContext } from "svelte";

import type { DeletionTarget } from "#lib/api/workspace-deletion.js";
import { createDialogHostContext } from "$ui/shared/dialog-views.js";

export const deletionDialogHost = createDialogHostContext();

export const [getDeletionDialog, provideDeletionDialog] = createContext<{
  open: (target: DeletionTarget) => void;
}>();
