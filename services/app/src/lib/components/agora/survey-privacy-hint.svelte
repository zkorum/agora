<script lang="ts">
  import * as m from "#lib/paraglide/messages.js";
  import { getTextDirection } from "#lib/paraglide/runtime.js";
  import Button from "$ui/shared/button.svelte";
  import Popover from "$ui/shared/popover.svelte";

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
  <p class="max-w-60 text-sm wrap-anywhere"
    >{m.project_survey_privacy_participant()}</p
  >
</Popover>
