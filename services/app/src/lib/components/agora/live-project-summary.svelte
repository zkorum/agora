<script lang="ts">
  import { createQuery, useQueryClient } from "@tanstack/svelte-query";

  import { projectAttributionOptions } from "#lib/api/project-attributions.js";
  import { projectBannerOptions } from "#lib/api/project-banner.js";
  import {
    clearUnavailableProjectSettings,
    isProjectSettingsUnavailable,
    type ProjectManagementSettings,
  } from "#lib/api/project-management-settings.js";
  import { isTransientReadFailure } from "#lib/api/safe-read-retry.js";
  import { SessionChangedError } from "#lib/api/session-changed-error.js";
  import * as m from "#lib/paraglide/messages.js";
  import { getProjectBodyExcerpt } from "$logic/agora/project-rich-text.js";
  import { formatExactAmount } from "$logic/shared/format-amount.js";
  import Button from "$ui/shared/button.svelte";
  import Skeleton from "$ui/shared/skeleton.svelte";

  import { getProjectManagementSession } from "./project-management-session.js";
  import type { ProjectSettingsLink } from "./project-settings-target.js";

  let {
    settings,
    userId,
    editField,
  }: {
    settings: ProjectManagementSettings;
    userId: string;
    editField: ProjectSettingsLink;
  } = $props();

  const session = getProjectManagementSession();
  const cache = useQueryClient();
  const projectManagementSlugId = $derived(settings.projectManagementSlugId);
  const client = $derived(
    session.userId === userId ? session.client : undefined,
  );
  function verifyScope(signal: AbortSignal) {
    signal.throwIfAborted();
    if (session.userId !== userId) throw new SessionChangedError();
  }
  function revoke(readingQueryKey?: readonly unknown[]) {
    clearUnavailableProjectSettings({
      cache,
      userId,
      projectManagementSlugId,
      readingQueryKey,
    });
  }
  const banner = createQuery(() =>
    projectBannerOptions({
      client,
      userId,
      projectManagementSlugId,
      refetchOnReconnect: true,
      verifyScope,
      onError: session.reportSessionError,
      onDenied: revoke,
    }),
  );
  const credits = createQuery(() =>
    projectAttributionOptions({
      client,
      projectManagementSlugId,
      enabled: !!client,
      queryKey: [
        "project-attributions",
        userId,
        projectManagementSlugId,
        "edit",
      ],
      verifyScope,
      onError(error) {
        session.reportSessionError(error);
        if (!isProjectSettingsUnavailable(error)) return false;
        revoke();
        return true;
      },
    }),
  );
  const image = $derived(
    !banner.isError || isTransientReadFailure(banner.error)
      ? banner.data
      : undefined,
  );
  const attributions = $derived(
    !credits.isError || isTransientReadFailure(credits.error)
      ? credits.data?.attributions
      : undefined,
  );
  const creditSummary = $derived.by(() => {
    if (!attributions?.length) return "—";
    const first = attributions[0];
    return attributions.length === 1
      ? first.displayName
      : m.project_workspace_organizations_summary({
          name: first.displayName,
          count: formatExactAmount(attributions.length - 1),
        });
  });
  const description = $derived(getProjectBodyExcerpt(settings.body));
</script>

{#snippet retry(message: string, refetch: () => void)}
  <div class="flex flex-wrap items-center gap-1">
    <span role="status">{message}</span>
    <Button variant="quiet" size="control" onclick={refetch}
      >{m.project_create_retry()}</Button
    >
  </div>
{/snippet}

<dl
  class="
    grid min-w-0 gap-x-6 gap-y-2 text-sm
    sm:grid-cols-2
  "
>
  <div class="min-w-0">
    <dt class="flex items-center gap-1 font-semibold">
      {m.project_create_body()}
      {@render editField("description", m.project_create_body())}
    </dt>
    <dd dir="auto" class="line-clamp-3 wrap-anywhere">{description || "—"}</dd>
  </div>
  <div class="min-w-0">
    <dt class="flex items-center gap-1 font-semibold">
      {m.project_banner_title()}
      {@render editField("banner", m.project_banner_title())}
    </dt>
    <dd>
      {#if image?.banner}
        <img
          src={image.banner.url}
          alt={m.project_banner_title()}
          class="h-16 w-full rounded-lg object-cover"
        />
      {:else if image}
        {m.project_banner_no_image()}
      {:else if banner.isPending}
        <Skeleton class="h-5 w-32" />
      {/if}
      {#if banner.isError}
        {@render retry(
          m.project_banner_read_failed(),
          () => void banner.refetch(),
        )}
      {/if}
    </dd>
  </div>
  <div class="min-w-0">
    <dt class="flex items-center gap-1 font-semibold">
      {m.project_create_credits()}
      {@render editField("credits", m.project_create_credits())}
    </dt>
    <dd>
      {#if attributions}
        <span class="wrap-anywhere" dir="auto">{creditSummary}</span>
      {:else if credits.isPending}
        <Skeleton class="h-5 w-32" />
      {/if}
      {#if credits.isError}
        {@render retry(
          m.project_credits_read_failed(),
          () => void credits.refetch(),
        )}
      {/if}
    </dd>
  </div>
  <div class="min-w-0">
    <dt class="flex items-center gap-1 font-semibold">
      {m.project_create_contact_heading()}
      {@render editField("contact", m.project_create_contact_heading())}
    </dt>
    <dd dir="auto" class="wrap-anywhere">{settings.contact?.email ?? "—"}</dd>
  </div>
</dl>
