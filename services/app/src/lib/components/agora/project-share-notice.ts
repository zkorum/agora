import * as m from "#lib/paraglide/messages.js";
import { dismissToast, showStatusToast } from "$ui/shared/toast.js";

import { projectInvitationAddressSchema } from "../../../../../shared/src/types/project-links.js";

const shareChangedId = "project-share-changed";

export function projectShareInvitation(address: string | undefined) {
  if (!address || !projectInvitationAddressSchema.safeParse(address).success)
    return undefined;
  return {
    title: m.participant_share_project_invitation(),
    description: m.participant_share_project_invitation_notice(),
  };
}

export function notifyProjectShareChanged() {
  showStatusToast({
    id: shareChangedId,
    message: m.project_share_changed(),
  });
}

export function dismissProjectShareChanged() {
  dismissToast(shareChangedId);
}
