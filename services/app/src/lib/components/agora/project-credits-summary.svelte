<script lang="ts">
  import type { ParticipantProject } from "#lib/api/agora/participant-project.js";
  import * as m from "#lib/paraglide/messages.js";
  import { formatAmount } from "$logic/shared/format-amount.js";
  import Button from "$ui/shared/button.svelte";

  import ParticipantCreditMark from "./participant-credit-mark.svelte";

  let {
    credits,
    onedit,
  }: {
    credits: ParticipantProject["credits"];
    onedit: () => void;
  } = $props();

  const editDescriptionId = $props.id();
  const firstCredit = $derived(credits.at(0));
  const additionalCount = $derived(Math.max(0, credits.length - 1));
  const count = $derived(formatAmount(additionalCount));
  const label = $derived.by(() => {
    if (!firstCredit) return m.project_create_add_credit();
    const summary = additionalCount
      ? m.project_workspace_organizations_summary({
          name: firstCredit.name,
          count,
        })
      : firstCredit.name;
    return `${m.project_create_credits()}: ${summary}`;
  });

  function edit(event: MouseEvent) {
    // Keep a return target for the settings dialog on browsers that don't focus on tap.
    if (event.currentTarget instanceof HTMLButtonElement) {
      event.currentTarget.focus({ preventScroll: true });
    }
    onedit();
  }
</script>

<dl
  class="
    mt-3 grid w-full max-w-lg min-w-0 items-center gap-x-3 rounded-xl border
    border-sky-lighter px-3 py-1.5
    sm:flex
  "
>
  <dt
    class="
      text-sm font-medium wrap-anywhere text-ink-light
      sm:w-32 sm:shrink-0
    "
  >
    {m.project_create_credits()}
  </dt>
  <dd class="min-w-0">
    <Button
      variant="quiet"
      size="control"
      class="
        min-h-11 max-w-full flex-wrap justify-start gap-2 px-2 py-1 text-start
      "
      aria-label={label}
      aria-describedby={editDescriptionId}
      aria-haspopup="dialog"
      onclick={edit}
    >
      <span class="max-w-full min-w-0 wrap-anywhere whitespace-normal">
        {#if firstCredit}
          <span class="me-1 inline-flex align-middle">
            <ParticipantCreditMark credit={firstCredit} size="compact" />
          </span>
        {/if}
        <bdi>{firstCredit?.name ?? m.project_create_add_credit()}</bdi>
      </span>
      <span
        class="flex max-w-full flex-wrap items-center gap-2"
        aria-hidden="true"
      >
        {#if additionalCount}
          <bdi
            dir="ltr"
            class="
              shrink-0 rounded-full bg-primary-lightest px-2 py-0.5 text-xs
              font-semibold whitespace-nowrap text-primary-dark
            ">+{count}</bdi
          >
        {/if}
        <span
          class={[
            "size-4 shrink-0 text-ink-light",
            firstCredit ? "icon-[lucide--pencil]" : "icon-[lucide--plus]",
          ]}
        ></span>
      </span>
    </Button>
    <span id={editDescriptionId} hidden
      >{m.project_workspace_edit_public_credits()}</span
    >
  </dd>
</dl>
