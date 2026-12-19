import {
  isChunkLoadError,
  reloadForChunkError,
} from "src/utils/error/chunkError";
import { getHeaderHeight } from "src/utils/html/scroll";
import { getConversationRouteContextFromRoute } from "src/utils/router/conversationRouteContext";
import { useRouterGuard } from "src/utils/router/guard";
import { withOnboardingAliases } from "src/utils/router/onboardingAliases";
import { registerOnboardingNavigation } from "src/utils/router/onboardingNavigation";
import { createOnboardingScrollPreservation } from "src/utils/router/onboardingScroll";
import { getSingleRouteParam } from "src/utils/router/params";
import { getRetiredConversationRoutes } from "src/utils/router/retiredConversationRoutes";
import { getConversationSurveyOnboardingPath } from "src/utils/survey/navigation";
import {
  createMemoryHistory,
  createRouter,
  createWebHashHistory,
  createWebHistory,
  type RouteLocationNormalized,
  type RouteLocationNormalizedLoaded,
} from "vue-router";
import { type RouteNamedMap, routes } from "vue-router/auto-routes";
import { z } from "zod";

import { defineRouter } from "#q-app/wrappers";

// Construction uses keyof RouteNamedMap to catch typos at compile time.
// ReadonlySet<string> allows .has(string) without casting route.name.
const conversationTabRouteNames: ReadonlySet<string> = new Set<
  keyof RouteNamedMap
>([
  "/conversation/[postSlugId]/",
  "/conversation/[postSlugId]/analysis",
  "/conversation/[postSlugId].embed/",
  "/conversation/[postSlugId].embed/analysis",
  "/project/[projectSlug]/conversation/[postSlugId]/",
  "/project/[projectSlug]/conversation/[postSlugId]/analysis",
]);

function isConversationTabSwitch({
  to,
  from,
}: {
  to: RouteLocationNormalized;
  from: RouteLocationNormalizedLoaded;
}): boolean {
  const toName = to.name;
  const fromName = from.name;

  if (typeof toName !== "string" || typeof fromName !== "string") {
    return false;
  }

  if (
    !conversationTabRouteNames.has(toName) ||
    !conversationTabRouteNames.has(fromName)
  ) {
    return false;
  }

  const toParams = to.params;
  const fromParams = from.params;

  if (!("postSlugId" in toParams) || !("postSlugId" in fromParams)) {
    return false;
  }

  const toProjectSlug =
    "projectSlug" in toParams ? toParams.projectSlug : undefined;
  const fromProjectSlug =
    "projectSlug" in fromParams ? fromParams.projectSlug : undefined;

  return (
    toParams.postSlugId === fromParams.postSlugId &&
    toProjectSlug === fromProjectSlug
  );
}

/*
 * If not building with SSR mode, you can
 * directly export the Router instantiation;
 *
 * The function below can be async too; either use
 * async/await or return a Promise which resolves
 * with the Router instance.
 */

export default defineRouter(function (/* { store, ssrContext } */) {
  const { conversationGuard, loggedInGuard } = useRouterGuard();

  const createHistory = process.env.SERVER
    ? createMemoryHistory
    : process.env.VUE_ROUTER_MODE === "history"
      ? createWebHistory
      : createWebHashHistory;

  const onboardingScroll = createOnboardingScrollPreservation({
    conversationTabRouteNames,
  });
  const Router = createRouter({
    scrollBehavior: (to, from, savedPosition) => {
      if (onboardingScroll.shouldPreserveScroll({ to, from })) {
        return false;
      }
      if (isConversationTabSwitch({ to, from })) {
        return false;
      }

      if (savedPosition) {
        return { left: 0, top: savedPosition.top };
      }
      if (to.name === "/legal/privacy/" && to.hash) {
        const heading = document.getElementById(to.hash.slice(1));
        if (heading?.closest("#privacy-policy-content")) {
          heading.focus({ preventScroll: true });
          return { el: heading, top: getHeaderHeight() };
        }
      }
      // WeChat fallback: replaceState fails in WeChat's WKWebView, so scroll
      // positions are saved to sessionStorage by the embeddedBrowserGuard patch
      try {
        const key = `wechat-scroll:${to.path}`;
        const stored = sessionStorage.getItem(key);
        if (stored) {
          sessionStorage.removeItem(key);
          const scroll = z
            .object({ top: z.number().optional() })
            .parse(JSON.parse(stored));
          return { left: 0, top: scroll.top ?? 0 };
        }
      } catch {
        // Ignore parse errors or sessionStorage restrictions
      }
      return { left: 0, top: 0 };
    },
    routes: [...withOnboardingAliases(routes), ...getRetiredConversationRoutes()],
    // Leave this as is and make changes in quasar.conf.js instead!
    // quasar.conf.js -> build -> vueRouterMode
    // quasar.conf.js -> build -> publicPath
    history: createHistory(process.env.VUE_ROUTER_BASE),
  });

  registerOnboardingNavigation(Router);

  Router.beforeEach((to, from) => {
    if (
      !import.meta.env.DEV &&
      typeof to.name === "string" &&
      to.name.startsWith("/dev/")
    ) {
      return { name: "/" };
    }

    // Redirect parent layout routes to their default child route.
    // Without this, navigating to the parent route renders the layout
    // but leaves <router-view> empty (no child component rendered).
    if (to.name === "/conversation/[postSlugId]") {
      return {
        name: "/conversation/[postSlugId]/",
        params: to.params,
        query: to.query,
        hash: to.hash,
      };
    }

    if (to.name === "/conversation/[postSlugId].embed") {
      return {
        name: "/conversation/[postSlugId].embed/",
        params: to.params,
        query: to.query,
        hash: to.hash,
      };
    }

    if (to.name === "/conversation/[postSlugId].onboarding") {
      const context = getConversationRouteContextFromRoute(to);
      if (context.kind !== "normal") {
        return {
          path: getConversationSurveyOnboardingPath({
            conversationSlugId: getSingleRouteParam(
              "postSlugId" in to.params ? to.params.postSlugId : undefined
            ),
            routeContext: context,
          }),
          query: to.query,
          hash: to.hash,
        };
      }

      return {
        name: "/conversation/[postSlugId].onboarding/",
        params: to.params,
        query: to.query,
        hash: to.hash,
      };
    }

    if (to.name === "/project/[projectSlug]/conversation/[postSlugId]") {
      return {
        name: "/project/[projectSlug]/conversation/[postSlugId]/",
        params: to.params,
        query: to.query,
        hash: to.hash,
      };
    }

    const loggedInTarget = loggedInGuard(to.name);
    if (loggedInTarget === "home") {
      return { name: "/" };
    }

    const target = conversationGuard(to.name, from.name);
    if (target == "home") {
      return { name: "/" };
    }
  });

  Router.onError((error, to) => {
    if (isChunkLoadError(error)) {
      reloadForChunkError({ error, navigateTo: to.fullPath });
    }
  });

  /*
  // This will update routes at runtime without reloading the page
  if (import.meta.hot) {
    handleHotUpdate(Router);
  }
  */

  return Router;
});
