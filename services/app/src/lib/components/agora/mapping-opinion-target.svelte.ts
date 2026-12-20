import { createQuery, useQueryClient } from "@tanstack/svelte-query";
import { untrack } from "svelte";
import { prefersReducedMotion } from "svelte/motion";

import {
  linkedOpinionOptions,
  type LinkedOpinionScope,
} from "#lib/api/linked-opinion.js";
import { isTransientReadFailure } from "#lib/api/safe-read-retry.js";
import * as m from "#lib/paraglide/messages.js";
import { navigating } from "$app/state";
import { showStatusToast } from "$ui/shared/toast.js";

type Target =
  | { kind: "link"; slug: string | undefined }
  | { kind: "publication"; slug: string };

function fromLink(params: readonly string[]): Target | undefined {
  if (!params.length) return;
  return {
    kind: "link",
    slug:
      params.length === 1 && /^[A-Za-z0-9_-]{1,10}$/.test(params[0])
        ? params[0]
        : undefined,
  };
}

/** A link survives a round trip through Analysis, which has its own URL. */
export function createMappingOpinionTarget(
  getScope: () => Omit<LinkedOpinionScope, "opinionSlugId"> & {
    active: boolean;
    opinionParams: readonly string[];
  },
) {
  const cache = useQueryClient();
  const scope = $derived(getScope());
  let link = untrack(() => fromLink(scope.opinionParams));
  let request = $state.raw(link);
  let wasActive = untrack(() => scope.active);
  let revealed: { request: Target; available: boolean } | undefined;

  function observeLink() {
    const fromAnalysis = !wasActive;
    wasActive = scope.active;
    if (!scope.active) return;
    const next = fromLink(scope.opinionParams);
    // Following the same link again should reveal it. Back and Forward
    // should restore the previous reading position, including any new turn.
    const follow =
      fromAnalysis && next && untrack(() => navigating.type !== "popstate");
    if (!follow && next?.kind === link?.kind && next?.slug === link?.slug)
      return;
    link = next;
    request = next;
  }
  $effect.pre(observeLink);

  const options = $derived(
    linkedOpinionOptions({ ...scope, opinionSlugId: request?.slug }),
  );
  const query = createQuery(() => options);
  const pending = $derived(!!request?.slug && query.isPending);
  const opinion = $derived(
    request?.slug &&
      (!query.isError || isTransientReadFailure(query.error)) &&
      query.data?.opinionSlugId === request.slug
      ? query.data
      : undefined,
  );
  const unavailable = $derived(
    !!request && (!request.slug || query.data === null),
  );

  function reveal(node: HTMLElement) {
    const current = request;
    if (!current || !scope.active) return;
    // A later removal can leave the inline notice far above the reader.
    // Announce it without scrolling them back to the top.
    if (revealed?.request === current) {
      if (revealed.available && unavailable)
        showStatusToast({
          id: `statement-${current.slug}`,
          message: m.participant_statement_unavailable(),
        });
      revealed.available = !unavailable;
      return;
    }
    const frame = requestAnimationFrame(() => {
      if (!node.isConnected || request !== current || !scope.active) return;
      revealed = { request: current, available: !unavailable };
      // A slow link lookup must not steal focus from a reader using a control.
      if (current.kind === "link" && document.activeElement !== document.body)
        return;
      node.focus({ preventScroll: true });
      node.scrollIntoView({
        block: "center",
        behavior: prefersReducedMotion.current ? "instant" : "smooth",
      });
    });
    return () => {
      cancelAnimationFrame(frame);
    };
  }

  return {
    get request() {
      return request;
    },
    get opinion() {
      return opinion;
    },
    get pending() {
      return pending;
    },
    get waitingToReveal() {
      return pending && revealed?.request !== request;
    },
    get unavailable() {
      return unavailable;
    },
    query,
    reveal,
    publish(slug: string) {
      request = { kind: "publication", slug };
    },
    clear() {
      request = undefined;
    },
    invalidate() {
      if (request?.slug)
        void cache.resetQueries({ queryKey: options.queryKey });
    },
  };
}
