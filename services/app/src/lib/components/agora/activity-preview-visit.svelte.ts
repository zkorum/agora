import { createContext, type Snippet, untrack } from "svelte";
import { SvelteMap } from "svelte/reactivity";

import type {
  PublishedContributor,
  PublishedMethod,
} from "$logic/agora/published-activity-review.js";
import type { DraftSaveOperation } from "$state/agora/draft-save.js";
import { getDialogHistory } from "$ui/shared/dialog-views.js";

import type { ConnectPreviewAnalysis } from "./activity-preview-frame.js";
import type { ActivityPreviewInput } from "./activity-preview-input.js";

export interface PreviewRetry {
  loading: boolean;
  retry: () => void;
}

export type PreviewPreparation =
  | { kind: "loading" | "refreshing" }
  | { kind: "unavailable"; message: string; recovery?: PreviewRetry };

export interface ActivityPreviewSource {
  getInput: () => ActivityPreviewInput | undefined;
  connectAnalysis?: ConnectPreviewAnalysis;
  getPreparation?: () => PreviewPreparation | undefined;
  getRetryRefresh?: () => PreviewRetry | undefined;
  isSupported?: () => boolean;
  isAvailable?: () => boolean;
  settingsDisabled?: () => boolean;
  isDirty?: () => boolean;
  discard?: () => void;
  draftSave?: {
    save: () => void;
    disabled: () => boolean;
    operation: () => DraftSaveOperation | undefined;
  };
}

interface DraftPublication {
  opener: Snippet;
  busy: () => boolean;
}

type FocusTarget = "preview" | "settings" | "share";

type PreviewScope = Readonly<{ key: string }>;
function createVisit(getScope: () => PreviewScope) {
  // Method detection may keep several draft editors mounted at once.
  const registrations = new SvelteMap<ActivityPreviewSource, PreviewScope>();
  const sources = $derived(
    [...registrations]
      .filter(([, scope]) => scope === getScope())
      .map(([candidate]) => candidate),
  );
  const source = $derived(
    sources.find(
      (candidate) =>
        candidate.isSupported?.() ?? candidate.isAvailable?.() ?? true,
    ),
  );
  const available = $derived(!!source && source.isAvailable?.() !== false);
  const contributors = new SvelteMap<PublishedContributor, PreviewScope>();
  const staged = $derived(
    [...contributors]
      .filter(([part, scope]) => scope === getScope() && part.dirty())
      .map(([part]) => part),
  );
  const publishedDisabled = $derived(
    !staged.length ||
      staged.some(
        (part) => part.disabled() || part.method() !== staged[0]?.method(),
      ),
  );
  let review = $state.raw<{
    scope: PreviewScope;
    method: PublishedMethod;
    parts: readonly PublishedContributor[];
  }>();
  const currentReview = $derived(
    review?.scope === getScope() ? review : undefined,
  );
  // Only the resolved editor mounts publication, and only for eligible owners.
  let publication = $state.raw<{
    scope: PreviewScope;
    controls: DraftPublication;
  }>();
  const currentPublication = $derived(
    publication?.scope === getScope() ? publication.controls : undefined,
  );
  const draftBusy = $derived(
    source?.draftSave?.operation() !== undefined ||
      currentPublication?.busy() === true,
  );
  let opened = $state.raw<ActivityPreviewSource>();
  const open = $derived(available && opened === source);
  const history = getDialogHistory();
  const historyOwner = "activity-preview";
  function trackPreview() {
    if (!open || !history) return;
    const original = source;
    return history.track({
      owner: historyOwner,
      dismiss() {
        opened = undefined;
      },
      reopen() {
        if (source === original && available && !currentReview && !draftBusy)
          opened = original;
      },
    });
  }
  $effect(trackPreview);
  let focusRequest = $state.raw<{ scope: PreviewScope; target: FocusTarget }>();
  return {
    register(candidate: ActivityPreviewSource) {
      registrations.set(candidate, untrack(getScope));
      return () => {
        if (source === candidate) history?.forget(historyOwner);
        registrations.delete(candidate);
        if (opened === candidate) opened = undefined;
      };
    },
    registerPublished(part: PublishedContributor) {
      contributors.set(part, untrack(getScope));
      return () => {
        contributors.delete(part);
        if (review?.parts.includes(part)) review = undefined;
      };
    },
    get publishedDirty() {
      return staged.length > 0;
    },
    get publishedDisabled() {
      return publishedDisabled;
    },
    get publishedBusy() {
      return !!currentReview;
    },
    get publishedReview() {
      return currentReview;
    },
    reviewPublished() {
      const first = staged.at(0);
      if (!first || publishedDisabled || currentReview || open) return;
      review = { scope: getScope(), method: first.method(), parts: staged };
    },
    closeReview() {
      review = undefined;
    },
    registerPublication(controls: DraftPublication) {
      publication = { scope: untrack(getScope), controls };
      return () => {
        if (publication?.controls === controls) publication = undefined;
      };
    },
    get publicationOpener() {
      return currentPublication?.opener;
    },
    get draftBusy() {
      return draftBusy;
    },
    get source() {
      return source;
    },
    get open() {
      return open;
    },
    get available() {
      return available;
    },
    get focusTarget() {
      return focusRequest?.scope === getScope()
        ? focusRequest.target
        : undefined;
    },
    requestFocus(target: FocusTarget) {
      focusRequest = { scope: getScope(), target };
    },
    finishFocus() {
      focusRequest = undefined;
    },
    get dirty() {
      return (
        staged.length > 0 || sources.some((candidate) => candidate.isDirty?.())
      );
    },
    discard() {
      for (const part of staged) part.discard();
      for (const candidate of sources)
        if (candidate.isDirty?.()) candidate.discard?.();
    },
    show() {
      if (available) opened = source;
    },
    close() {
      opened = undefined;
    },
  };
}

export const [
  getActivityPreviewVisit,
  setActivityPreviewVisit,
  hasActivityPreviewVisit,
] = createContext<ReturnType<typeof createVisit>>();

export function provideActivityPreviewVisit(getScope: () => PreviewScope) {
  const visit = createVisit(getScope);
  setActivityPreviewVisit(visit);
  return visit;
}
