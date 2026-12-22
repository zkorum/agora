import * as m from "#lib/paraglide/messages.js";
import { dismissToast, showStatusToast } from "$ui/shared/toast.js";

const shareChangedId = "project-share-changed";

export function notifyProjectShareChanged() {
  showStatusToast({
    id: shareChangedId,
    message: m.project_share_changed(),
  });
}

export function dismissProjectShareChanged() {
  dismissToast(shareChangedId);
}
