import { captureException } from "@sentry/sveltekit";
import type {
  CaughtError,
  Handle,
  HandleServerError,
} from "@sveltejs/kit/hooks";

import { baseLocale, locales } from "#lib/paraglide/runtime.js";
import { paraglideMiddleware } from "#lib/paraglide/server.js";
import { sentryEnabled } from "#lib/sentry-enabled.js";
import type { ErrorRoute } from "#lib/sentry-options.js";
import { isMarketingPage } from "#lib/seo.js";
import { building, dev } from "$app/env";
import { isEmbedRoute } from "$logic/agora/participant-paths.js";

export const handle: Handle = ({ event, resolve }) =>
  paraglideMiddleware(
    event.request,
    async ({ request: localizedRequest, locale }) => {
      event.setHeaders({ "x-content-type-options": "nosniff" });
      // Apply before subresources load, including on links carrying a capability.
      const marketing = isMarketingPage(event.route.id);
      if (!marketing && !building)
        event.setHeaders({
          "referrer-policy": "no-referrer",
          "cache-control": "private, no-store",
        });
      const response = await resolve(
        { ...event, request: localizedRequest },
        {
          preload: (asset) => {
            if (asset.type === "font")
              return (
                asset.filename ===
                "src/lib/assets/fonts/albert-sans/AlbertSans-Variable.woff2"
              );
            if (
              asset.type === "js" &&
              ((marketing && event.route.id !== "/") ||
                event.route.id === "/(agora)/manage")
            )
              return !asset.path.includes("/immutable/chunks/");
            return true;
          },
          transformPageChunk: ({ html }) =>
            html
              .replace("%lang%", locale)
              .replace("%locales%", locales.join(","))
              .replace("%baseLocale%", baseLocale)
              .replace(
                "%dir%",
                ["ar", "fa", "he"].includes(locale) ? "rtl" : "ltr",
              ),
        },
      );
      if (!response.headers.get("content-type")?.startsWith("text/html"))
        return response;
      if (
        response.status !== 200 ||
        (!marketing && !event.locals.publicDocument)
      )
        response.headers.set("x-robots-tag", "noindex, nofollow");
      // setHeaders would replace Kit's script policy, including its per-request nonce.
      if (!isEmbedRoute(event.route.id)) {
        response.headers.append(
          "content-security-policy",
          "frame-ancestors 'self'",
        );
      }
      // Keep the normal hydrated unavailable/Retry UI, including history cleanup.
      if (response.status === 200 && event.locals.documentStatus)
        return new Response(response.body, {
          status: event.locals.documentStatus,
          headers: response.headers,
        });
      return response;
    },
  );

export const handleError = (({
  kind,
  error,
  event,
}: CaughtError & { event: ErrorRoute }) => {
  if (kind !== "unknown") return;

  if (sentryEnabled && !building && !dev) {
    try {
      captureException(error, { tags: { kitRoute: event.route.id } });
      return;
    } catch {
      // Reporting must not throw from the error hook.
    }
  }
  console.error("[Server Error]", dev ? error : event.route.id);
}) satisfies HandleServerError;
