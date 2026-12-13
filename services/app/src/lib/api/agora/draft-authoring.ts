import * as m from "#lib/paraglide/messages.js";
import { gatheringAnswerLimits } from "$logic/agora/gathering-format.js";

export function defaultGatheringResponseFormat() {
  // Field identities are scoped to a draft's format. Keep the template stable
  // for older drafts that have no saved format yet.
  return [
    {
      fieldId: "77869f8a-859b-49ac-b678-13838e083e92",
      label: m.authoring_title(),
      required: true,
      characterLimit: gatheringAnswerLimits.short,
    },
    {
      fieldId: "c6d69159-9238-4d7f-8b64-b1b4fac7e1d4",
      label: m.project_create_body(),
      required: true,
      characterLimit: gatheringAnswerLimits.long,
    },
  ];
}
