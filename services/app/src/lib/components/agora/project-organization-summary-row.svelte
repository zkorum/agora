<script lang="ts">
  import { type ComponentProps, tick } from "svelte";

  import * as m from "#lib/paraglide/messages.js";
  import { formatExactAmount } from "$logic/shared/format-amount.js";
  import Button from "$ui/shared/button.svelte";
  import Icon from "$ui/shared/icon.svelte";
  import ReadRetry from "$ui/shared/read-retry.svelte";
  import Spinner from "$ui/shared/spinner.svelte";

  import { managementProjectSlugHref } from "./management-navigation.js";
  import OrganizationLogo from "./organization-logo.svelte";
  import { projectSettingsHash } from "./project-settings-target.js";

  let {
    projectSlugId,
    target,
    openSettings,
    canEdit,
    loading,
    retry,
    value,
  }: {
    projectSlugId: string;
    target: "ownership" | "credits";
    openSettings: (event: MouseEvent) => Promise<void>;
    canEdit: boolean;
    loading: boolean;
    retry: ComponentProps<typeof ReadRetry> | undefined;
    value:
      | string
      | { name: string; image?: string; role?: string; count: number }
      | undefined;
  } = $props();

  const summaryId = $props.id();
  const retryId = `${summaryId}-retry`;
  let link = $state.raw<HTMLElement | null>(null);
  const hash = $derived(projectSettingsHash(target));
  const field = $derived(
    target === "ownership"
      ? m.project_summary_managed_by()
      : m.project_create_credits(),
  );
  const label = $derived(canEdit ? m.project_summary_edit({ field }) : field);

  async function focusUpdatedRow() {
    await tick();
    if (document.activeElement === document.body) link?.focus();
  }
  function preserveRetryFocus() {
    if (
      !retry &&
      document.getElementById(retryId)?.contains(document.activeElement)
    )
      void focusUpdatedRow();
  }
  $effect.pre(preserveRetryFocus);
</script>

<Button
  bind:ref={link}
  variant="unstyled"
  class="
    grid min-h-9 w-full min-w-0 cursor-pointer grid-cols-1 items-center gap-x-4
    gap-y-1 rounded-lg py-1.5 pe-2 text-start text-sm font-semibold
    wrap-anywhere text-ink-dark
    hover:bg-sky-lightest
    focus-visible:bg-sky-lightest focus-visible:outline-2
    focus-visible:outline-offset-2 focus-visible:outline-primary-base
    @lg:grid-cols-[7.5rem_minmax(0,1fr)] @lg:py-1
  "
  href={`${managementProjectSlugHref(projectSlugId, "settings")}${hash}`}
  data-project-settings-opener={hash}
  aria-label={label}
  aria-describedby={value ? summaryId : undefined}
  aria-haspopup="dialog"
  aria-busy={loading}
  title={label}
  onclick={openSettings}
>
  <span class="flex min-w-0 items-center gap-2 text-ink-light">
    <Icon name={target === "ownership" ? "people" : "globe"} size={16} />
    {field}
  </span>
  <span class="flex min-h-7 min-w-0 items-center gap-3">
    <span
      id={summaryId}
      class="
        flex min-w-0 flex-1 items-center gap-2
        @lg:flex-initial
      "
    >
      {#if typeof value === "string"}
        {value}
      {:else if value}
        <OrganizationLogo
          name={value.name}
          image={value.image}
          size="compact"
        />
        <span
          class="
            flex min-w-0 flex-1 flex-wrap items-baseline gap-x-2
            @lg:flex-initial
          "
        >
          <bdi class="min-w-0">{value.name}</bdi>
          {#if value.role}
            <span class="text-xs text-ink-light">{value.role}</span>
          {/if}
        </span>
        {#if value.count > 1}
          <bdi
            dir="ltr"
            class="
              shrink-0 rounded-md bg-sky-lighter px-1.5 py-0.5 text-xs
              whitespace-nowrap
            ">+{formatExactAmount(value.count - 1)}</bdi
          >
        {/if}
      {:else if loading}
        <Spinner />
      {/if}
    </span>
    {#if canEdit}
      <span
        class="icon-[lucide--pencil] size-4 shrink-0 text-ink-light"
        aria-hidden="true"
      ></span>
    {:else}
      <span class="flex text-ink-light"
        ><Icon name="chevronForward" size={16} /></span
      >
    {/if}
  </span>
</Button>
{#if retry}
  <div id={retryId}>
    <ReadRetry {...retry} />
  </div>
{/if}
