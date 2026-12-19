import * as m from "#lib/paraglide/messages.js";
import { gatheringAnswerLimits } from "$logic/agora/gathering-format.js";

export function defaultGatheringResponseFormat() {
  // Field identities are scoped to a draft's format. Keep the template stable
  // for older drafts that have no saved format yet.
  return [
    {
      fieldId: "c6d69159-9238-4d7f-8b64-b1b4fac7e1d4",
      label: m.gathering_format_proposal(),
      required: true,
      characterLimit: gatheringAnswerLimits.long,
    },
  ];
}
