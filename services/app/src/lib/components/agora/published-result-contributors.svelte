<script lang="ts">
  import { useQueryClient } from "@tanstack/svelte-query";
  import { onDestroy } from "svelte";

  import { refreshActivityReports } from "#lib/api/activity-report-cache.js";
  import { publishedGatheringSetupOptions } from "#lib/api/published-gathering.js";
  import {
    mappingResultPreferenceKey,
    mappingResultPreferenceOptions,
    participationSettingsOptions,
  } from "#lib/api/published-mapping-setup.js";
  import { resultsVisibilityOptions } from "#lib/api/results-visibility.js";
  import { SessionChangedError } from "#lib/api/session-changed-error.js";
  import * as m from "#lib/paraglide/messages.js";
  import { getDisplayLocale } from "$components/shared/display-language-navigation.js";
  import type { PublishedMethod } from "$logic/agora/published-activity-review.js";

  import { getActivityPreviewVisit } from "./activity-preview-visit.svelte.js";
  import { getProjectManagementSession } from "./project-management-session.js";
  import { getPublishedPreviewSettings } from "./published-preview-settings.svelte.js";
  import {
    reviewResultPreference,
    reviewVisibility,
  } from "./published-result-review.js";

  let {
    conversationSlugId,
    userId,
    method,
  }: {
    conversationSlugId: string;
    userId: string;
    method: PublishedMethod;
  } = $props();
  const session = getProjectManagementSession();
  const cache = useQueryClient();
  const visit = getActivityPreviewVisit();
  const { visibility, mappingPreference } = getPublishedPreviewSettings();
  const scope = $derived({
    client: session.client,
    getUserId: () => session.userId,
    conversationSlugId,
    locale: getDisplayLocale(),
    onSessionError: session.reportSessionError,
  });
  const visibilityMethod = $derived(method === "polis" ? "mapping" : method);
  const visibilityOptions = $derived(
    resultsVisibilityOptions({ ...scope, method: visibilityMethod }),
  );
  const preferenceOptions = $derived(mappingResultPreferenceOptions(scope));
  let mounted = true;
  onDestroy(() => {
    mounted = false;
  });
  const disabled = () =>
    !mounted || !session.client || session.userId !== userId;
  function discardVisibility() {
    visibility.set(undefined);
  }
  function discardPreference() {
    mappingPreference.set(undefined);
  }

  onDestroy(
    visit.registerPublished({
      section: "visibility",
      method: () => method,
      dirty: () => !!visibility.current,
      disabled,
      discard: discardVisibility,
      async review() {
        const edit = visibility.current;
        if (!edit) return { kind: "satisfied" };
        const options = visibilityOptions;
        await cache.cancelQueries({ queryKey: options.queryKey, exact: true });
        if (disabled() || options !== visibilityOptions)
          throw new SessionChangedError();
        // Visibility reads enforce edit access but do not expose moderation locks.
        const [saved, access] = await Promise.all([
          cache.query({ ...options, staleTime: 0 }),
          cache.query(participationSettingsOptions(scope)),
        ]);
        if (disabled() || options !== visibilityOptions)
          throw new SessionChangedError();
        if (saved.kind === "linked")
          return {
            kind: "blocked",
            message: m.published_comparison_stale_edit(),
          };
        if (access === "unavailable")
          return {
            kind: "blocked",
            message: m.participant_conversation_not_found(),
          };
        if (access.isLocked)
          return {
            kind: "blocked",
            message: m.participation_settings_locked(),
          };
        return reviewVisibility({
          method: visibilityMethod,
          original: edit.expected,
          current: saved.visibility,
          mine: edit.value,
          undo: discardVisibility,
        });
      },
      async saved() {
        await Promise.all([
          // Gathering Setup also projects this policy onto its response list.
          method === "gathering" &&
            cache.invalidateQueries(
              { queryKey: publishedGatheringSetupOptions(scope).queryKey },
              { cancelRefetch: false },
            ),
          cache.resetQueries({
            queryKey: visibilityOptions.queryKey,
            exact: true,
          }),
          refreshActivityReports({
            cache,
            conversationSlugId,
            method: visibilityMethod,
            mode: "reset",
          }),
        ]);
      },
    }),
  );
  onDestroy(
    visit.registerPublished({
      section: "resultPreference",
      method: () => "polis",
      dirty: () => !!mappingPreference.current,
      disabled: () => disabled() || method !== "polis",
      discard: discardPreference,
      async review() {
        const edit = mappingPreference.current;
        if (!edit) return { kind: "satisfied" };
        const options = preferenceOptions;
        await cache.cancelQueries({ queryKey: options.queryKey, exact: true });
        if (disabled() || method !== "polis" || options !== preferenceOptions)
          throw new SessionChangedError();
        const saved = await cache.query(options);
        if (disabled() || options !== preferenceOptions)
          throw new SessionChangedError();
        if (saved === "unavailable")
          return {
            kind: "blocked",
            message: m.participant_conversation_not_found(),
          };
        return reviewResultPreference({ edit, saved, undo: discardPreference });
      },
      async saved() {
        await Promise.all([
          cache.resetQueries({
            queryKey: [mappingResultPreferenceKey, userId, conversationSlugId],
          }),
          refreshActivityReports({
            cache,
            conversationSlugId,
            method: "mapping",
            mode: "invalidate",
          }),
        ]);
      },
    }),
  );
</script>
