import { createContext } from "svelte";
import { SvelteMap } from "svelte/reactivity";

import type { QvDraftResolution } from "#lib/api/qv-draft.js";
import type { draftAuthoringContentSchema } from "$logic/agora/conversation-authoring-content.js";

import type { PrioritizingDraftRequest } from "./prioritizing-draft-save.js";

export interface QvDraftFields {
  title: string;
  descriptionHtml: string;
  allowOpposition: boolean;
  statements: ReturnType<
    typeof draftAuthoringContentSchema.parse
  >["statements"];
}

export interface QvDraftEdit {
  original: Extract<QvDraftResolution, { kind: "draft" }>["draft"];
  fields: QvDraftFields;
}

export const [getQvDraftEdits, setQvDraftEdits] = createContext<{
  edits: SvelteMap<string, QvDraftEdit>;
  requests: SvelteMap<string, PrioritizingDraftRequest>;
}>();

export function provideQvDraftEdits() {
  const edits = new SvelteMap<string, QvDraftEdit>();
  const requests = new SvelteMap<string, PrioritizingDraftRequest>();
  setQvDraftEdits({ edits, requests });
  return {
    clear() {
      edits.clear();
      requests.clear();
    },
  };
}
