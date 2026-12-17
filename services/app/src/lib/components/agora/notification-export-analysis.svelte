<script lang="ts">
  import { createQuery } from "@tanstack/svelte-query";

  import { mappingReportOptions } from "#lib/api/mapping-report.js";
  import { showReadRetry } from "#lib/api/safe-read-retry.js";
  import * as m from "#lib/paraglide/messages.js";
  import { goto } from "$app/navigation";
  import { page } from "$app/state";
  import { getDisplayLocale } from "$components/shared/display-language-navigation.js";
  import { participantConversationHref } from "$logic/agora/participant-paths.js";
  import Button from "$ui/shared/button.svelte";

  import { managementConversationHref } from "./management-navigation.js";
  import { previousScreenState } from "./organization-navigation.js";
  import { getProjectManagementSession } from "./project-management-session.js";

  let {
    token,
    conversationSlugId,
    getUserId,
  }: {
    token: string;
    conversationSlugId: string;
    getUserId: () => string | undefined;
  } = $props();
  const session = getProjectManagementSession();

  // Use the report's actual admission decision, not a requester receipt,
  // a bundle URL, or permissions to create a different export.
  function options({
    audience,
    enabled,
  }: {
    audience: "participant" | "management";
    enabled: boolean;
  }) {
    return {
      ...mappingReportOptions({
        scope: {
          client: session.client,
          conversationSlugId,
          locale: getDisplayLocale(),
          audience,
          getUserId,
          onSessionError: session.reportSessionError,
        },
        enabled,
      }),
      refetchInterval: false as const,
      gcTime: 0,
    };
  }
  const participant = createQuery(() =>
    options({ audience: "participant", enabled: true }),
  );
  const checkManagement = $derived(
    !!session.userId &&
      participant.isFetchedAfterMount &&
      participant.isSuccess &&
      participant.data.kind === "restricted",
  );
  const management = createQuery(() =>
    options({ audience: "management", enabled: checkManagement }),
  );
  const access = $derived(checkManagement ? management : participant);
  let pending = $state(false);
  let failed = $state(false);
  async function open(event: MouseEvent & { currentTarget: HTMLElement }) {
    if (pending) return;
    const button = event.currentTarget;
    const owner = getUserId();
    const current = access;
    pending = true;
    failed = false;
    try {
      const result = await current.refetch();
      if (
        !result.isSuccess ||
        result.data.kind !== "report" ||
        !owner ||
        getUserId() !== owner ||
        !button.isConnected ||
        page.state.notificationExport !== token ||
        current !== access
      )
        return;
      const state = previousScreenState(page.route.id);
      const href = checkManagement
        ? managementConversationHref(conversationSlugId, "analysis")
        : `${participantConversationHref({ conversationSlugId })}?tab=analysis`;
      await goto(href, {
        replace: true,
        state: {
          ...state,
          participantOrigin: state.previousScreen,
          notificationExport: token,
        },
      });
    } catch {
      failed = true;
    } finally {
      pending = false;
    }
  }
</script>

{#if failed || showReadRetry(access)}
  <div class="flex flex-wrap items-center justify-between gap-2">
    <p role="alert">{m.participant_conversation_load_error()}</p>
    <Button
      variant="neutral"
      size="control"
      loading={access.isFetching}
      onclick={async () => {
        await access.refetch();
        failed = false;
      }}>{m.auth_retry()}</Button
    >
  </div>
{:else if access.isFetchedAfterMount && access.isSuccess && access.data.kind === "report"}
  <Button
    variant="solid"
    size="control"
    class="max-w-full justify-self-start wrap-anywhere whitespace-normal"
    loading={pending}
    onclick={open}>{m.conversation_export_open_analysis()}</Button
  >
{/if}
