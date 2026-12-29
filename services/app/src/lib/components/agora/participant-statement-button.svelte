<script lang="ts">
  import * as m from "#lib/paraglide/messages.js";
  import Button from "$ui/shared/button.svelte";

  import type { ParticipantStatementControls } from "./view-types.js";

  let {
    add,
    variant = "solid",
    composerTrigger = $bindable(null),
    class: className,
  }: {
    add: NonNullable<ParticipantStatementControls["add"]>;
    variant?: "outline" | "solid";
    composerTrigger?: HTMLElement | null;
    class?: string;
  } = $props();
</script>

<Button
  {variant}
  size="control"
  aria-haspopup="dialog"
  aria-label={m.participant_statement_add()}
  class={[
    `
      min-h-11 max-w-full min-w-0
      max-md:gap-1.5 max-md:px-3
    `,
    className,
  ]}
  data-statement-trigger=""
  bind:ref={composerTrigger}
  disabled={add.disabled}
  loading={add.busy}
  onclick={(event: MouseEvent & { currentTarget: HTMLButtonElement }) => {
    add.open(event.currentTarget);
  }}
>
  {#if !add.busy}
    <span class="icon-[lucide--plus] size-4 shrink-0" aria-hidden="true"></span>
  {/if}
  <span
    class="
      min-w-0 wrap-anywhere whitespace-normal
      md:hidden
    ">{m.authoring_statement()}</span
  >
  <span
    class="
      min-w-0 wrap-anywhere whitespace-normal
      max-md:hidden
    ">{m.participant_statement_add()}</span
  >
</Button>
