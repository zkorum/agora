<script lang="ts">
  import type { Snippet } from "svelte";

  import * as m from "#lib/paraglide/messages.js";
  import { getTextDirection } from "#lib/paraglide/runtime.js";
  import Button from "$ui/shared/button.svelte";
  import Popover from "$ui/shared/popover.svelte";

  let {
    showAggregatePrivacy,
    privacyDisclosure,
  }: {
    showAggregatePrivacy: boolean;
    privacyDisclosure?: Snippet;
  } = $props();

  const label = $derived(m.survey_response_privacy());
</script>

<Popover
  {label}
  portalProps={{ disabled: true }}
  contentProps={{
    dir: getTextDirection(),
    align: "center",
    class: "px-3 py-2",
  }}
>
  {#snippet triggerButton({ props })}
    <Button
      {...props}
      type="button"
      variant="unstyled"
      aria-label={label}
      title={label}
      class="
        inline-flex size-8 shrink-0 cursor-pointer items-center justify-center
        rounded-full text-ink-light
        hover:bg-sky-lighter
        focus-visible:outline-2 focus-visible:outline-primary-base
        pointer-coarse:size-11
      "
    >
      <span class="icon-[lucide--shield-check] size-4" aria-hidden="true"
      ></span>
    </Button>
  {/snippet}
  <div class="grid max-w-60 gap-1.5 text-sm/5 wrap-anywhere">
    {#if showAggregatePrivacy}
      <p>{m.project_survey_privacy_participant()}</p>
    {/if}
    {@render privacyDisclosure?.()}
  </div>
</Popover>
