<script lang="ts">
  import { createQuery } from "@tanstack/svelte-query";

  import { hasHttpStatus } from "#lib/api/api-request-error.js";
  import { postApiV1ConversationAiUsage } from "#lib/api/generated/sdk.gen.js";
  import { safeReadRetry, showReadRetry } from "#lib/api/safe-read-retry.js";
  import * as m from "#lib/paraglide/messages.js";
  import { getDisplayLocale } from "$components/shared/display-language-navigation.js";
  import { formatPercent } from "$logic/shared/format-amount.js";
  import Button from "$ui/shared/button.svelte";
  import Skeleton from "$ui/shared/skeleton.svelte";

  import type { AccountSettingsUser } from "./view-types.js";

  let { account }: { account: AccountSettingsUser } = $props();

  const usage = createQuery(() => ({
    queryKey: ["ai-usage", account.userId],
    queryFn: async ({ signal }: { signal: AbortSignal }) => {
      try {
        const { data } = await postApiV1ConversationAiUsage({
          client: account.settingsClient,
          body: {},
          signal,
          throwOnError: true,
        });
        return data;
      } catch (error) {
        if (!signal.aborted) account.sessionActions.reportError(error);
        throw error;
      }
    },
    ...safeReadRetry,
    gcTime: 0,
    refetchOnReconnect: true,
  }));
  const current = $derived(
    hasHttpStatus(usage.error, [401, 403]) ? undefined : usage.data,
  );
  const dates = $derived(
    new Intl.DateTimeFormat(getDisplayLocale(), {
      dateStyle: "medium",
      timeStyle: "short",
    }),
  );
</script>

<div class="grid gap-3 text-sm text-ink-dark" aria-busy={usage.isPending}>
  {#if current}
    {@const percent = current.usedPercent}
    <p class="font-semibold"
      >{m.ai_allowance_used({ percent: formatPercent(percent / 100) })}</p
    >
    <div
      class="h-2 overflow-hidden rounded-full bg-sky-lighter"
      aria-hidden="true"
    >
      <div
        class={[
          "h-full w-(--usage) rounded-full",
          percent >= 90 ? "bg-yellow-base" : "bg-primary-base",
        ]}
        style:--usage={`${percent}%`}
      ></div>
    </div>
    {#if percent >= 90 && percent < 100}
      <p class="text-yellow-darkest">{m.ai_allowance_low()}</p>
    {/if}
    {#if current.nextReleaseAt}
      <p
        >{m.ai_allowance_release({
          date: dates.format(new Date(current.nextReleaseAt)),
        })}</p
      >
    {/if}
  {:else if usage.isPending && !showReadRetry(usage)}
    <Skeleton class="h-12 w-full" />
  {/if}
  {#if showReadRetry(usage)}
    <p role="status">{m.auth_request_error()}</p>
    <Button
      variant="neutral"
      class="justify-self-start"
      loading={usage.isFetching}
      onclick={() => void usage.refetch()}>{m.auth_retry()}</Button
    >
  {/if}
  <p class="text-ink-light">{m.ai_allowance_help()}</p>
</div>
