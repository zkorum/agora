import * as m from "#lib/paraglide/messages.js";
import {
  type PrioritizationMethod,
  prioritizationMethods,
} from "$logic/agora/prioritization-method.js";

const messages = {
  pairwise: {
    label: m.draft_preview_pairwise,
    description: m.draft_preview_pairwise_help,
  },
  bws: {
    label: m.draft_preview_bws,
    description: m.draft_preview_bws_help,
  },
  qv: { label: m.draft_preview_qv, description: m.authoring_qv_help },
} satisfies Record<
  PrioritizationMethod,
  { label: () => string; description: () => string }
>;

export function prioritizationMethodLabel(method: PrioritizationMethod) {
  return messages[method].label();
}

export function prioritizationMethodChoices() {
  return prioritizationMethods.map((method) => ({
    value: method,
    icon: method,
    label: prioritizationMethodLabel(method),
    description: messages[method].description(),
  }));
}
