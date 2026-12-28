import type { ClientCaughtError, HandleClientError } from "@sveltejs/kit/hooks";
import { config } from "zod/v4/core";

import { mayHaveBrowserDevice } from "#lib/api/browser-device-presence.js";
import { deLocalizeUrl } from "#lib/paraglide/runtime.js";
import { sentryEnabled } from "#lib/sentry-enabled.js";
import { type ErrorRoute, sentryOptions } from "#lib/sentry-options.js";
import { isMarketingPage } from "#lib/seo.js";
import { page } from "$app/state";
import { recoverFromDynamicImportError } from "$logic/shared/dynamic-import-error";
import { initializeGraphemeSegmentation } from "$logic/shared/grapheme-compatibility.js";

config({ jitless: true });

async function preloadSessionModules() {
  const { pathname } = deLocalizeUrl(new URL(location.href));
  if (
    pathname === "/manage" ||
    (pathname === "/" && (await mayHaveBrowserDevice()))
  ) {
    await Promise.allSettled([
      import("#lib/api/active-session.js"),
      import("#lib/api/browser-ucan.js"),
    ]);
  }
}

export function init() {
  void preloadSessionModules();
  return initializeGraphemeSegmentation();
}

let sentryPromise: ReturnType<typeof initializeSentry> | undefined;

async function initializeSentry() {
  try {
    const sentry = await import("@sentry/sveltekit");
    sentry.init(sentryOptions);
    return sentry;
  } catch (error) {
    // Share an in-flight attempt, but do not permanently cache a failed SDK load.
    sentryPromise = undefined;
    throw error;
  }
}

async function reportError({
  error,
  route,
}: ErrorRoute & { error: unknown }): Promise<void> {
  try {
    sentryPromise ??= initializeSentry();
    const sentry = await sentryPromise;
    sentry.captureException(error, { tags: { kitRoute: route.id } });
  } catch {
    console.error("[Sentry] Failed to report client error", route.id);
  }
}

export const handleError = (({
  kind,
  error,
  event,
}: ClientCaughtError & { event: ErrorRoute }) => {
  if (kind !== "unknown") return;

  // Kit also reports failed hover preloads here. Never reload a running
  // workspace (including unsaved drafts) just because a link was hovered.
  if (
    (page.route.id === null || isMarketingPage(page.route.id)) &&
    recoverFromDynamicImportError(error)
  ) {
    return;
  }

  if (sentryEnabled) {
    // Rendering errors require a synchronous hook unless experimental async is enabled.
    void reportError({ error, route: event.route });
  } else {
    // Error messages and stacks can contain private links even with Sentry off.
    console.error(
      "[Client Error]",
      import.meta.env.PROD ? event.route.id : error,
    );
  }
}) satisfies HandleClientError;
