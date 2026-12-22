<script lang="ts">
  import { useQueryClient } from "@tanstack/svelte-query";
  import { onDestroy } from "svelte";

  import {
    refreshActivityReports,
    refreshConversationPages,
  } from "#lib/api/activity-report-cache.js";
  import { publishedSurveyOptions } from "#lib/api/published-activity-survey.js";
  import {
    participationSettingsKey,
    participationSettingsOptions,
  } from "#lib/api/published-mapping-setup.js";
  import * as m from "#lib/paraglide/messages.js";
  import { getDisplayLocale } from "$components/shared/display-language-navigation.js";
  import type { PublishedMethod } from "$logic/agora/published-activity-review.js";

  import { getActivityPreviewVisit } from "./activity-preview-visit.svelte.js";
  import { getProjectManagementSession } from "./project-management-session.js";
  import { reviewPublishedSurvey } from "./published-activity-survey-review.js";
  import { reviewParticipation } from "./published-participation-review.js";
  import { getPublishedPreviewSettings } from "./published-preview-settings.svelte.js";

  let {
    userId,
    conversationSlugId,
    method,
  }: { userId: string; conversationSlugId: string; method: PublishedMethod } =
    $props();
  const session = getProjectManagementSession();
  const visit = getActivityPreviewVisit();
  const { participation, survey } = getPublishedPreviewSettings();
  const cache = useQueryClient();
  const scope = $derived({
    client: session.client,
    conversationSlugId,
    userId,
    getUserId: () => session.userId,
    locale: getDisplayLocale(),
    onSessionError: session.reportSessionError,
  });
  let mounted = true;
  onDestroy(() => {
    mounted = false;
  });
  const disabled = () =>
    !mounted || session.userId !== userId || !session.client;

  async function readParticipation() {
    const options = participationSettingsOptions(scope);
    await cache.cancelQueries({ queryKey: options.queryKey, exact: true });
    if (disabled()) return "unavailable";
    return await cache.query(options);
  }
  async function readSurvey() {
    const options = publishedSurveyOptions({
      ...scope,
      onDenied: () => {
        survey.set(undefined);
      },
    });
    await cache.cancelQueries({ queryKey: options.queryKey, exact: true });
    if (disabled()) return "unavailable";
    return await cache.query({ ...options, staleTime: 0 });
  }

  onDestroy(
    visit.registerPublished({
      section: "participation",
      method: () => method,
      dirty: () => !!participation.current,
      disabled,
      discard() {
        participation.set(undefined);
      },
      async review() {
        const draft = participation.current;
        if (!draft) return { kind: "satisfied" };
        const current = await readParticipation();
        if (disabled() || current === "unavailable")
          return {
            kind: "blocked",
            message: m.participant_conversation_not_found(),
          };
        return reviewParticipation({
          draft,
          current,
          update(next) {
            participation.set(next);
          },
        });
      },
      async saved() {
        void refreshConversationPages({
          cache,
          conversationSlugIds: [conversationSlugId],
        });
        await cache.invalidateQueries({
          queryKey: [participationSettingsKey, userId, conversationSlugId],
          refetchType: "none",
        });
        await readParticipation();
      },
    }),
  );
  onDestroy(
    visit.registerPublished({
      section: "survey",
      method: () => method,
      dirty: () => !!survey.current,
      disabled,
      discard() {
        survey.set(undefined);
      },
      async review() {
        const draft = survey.current;
        if (!draft) return { kind: "satisfied" };
        const current = await readSurvey();
        if (disabled() || current === "unavailable")
          return {
            kind: "blocked",
            message: m.participant_conversation_not_found(),
          };
        return reviewPublishedSurvey({
          draft,
          current,
          method,
          update(next) {
            survey.set(next);
          },
        });
      },
      async saved() {
        void refreshConversationPages({
          cache,
          conversationSlugIds: [conversationSlugId],
        });
        void refreshActivityReports({
          cache,
          conversationSlugId,
          method: method === "polis" ? "mapping" : method,
          mode: "reset",
        });
        await readSurvey();
      },
    }),
  );
</script>
