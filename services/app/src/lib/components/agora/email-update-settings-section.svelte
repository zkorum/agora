<script lang="ts">
  import * as m from "#lib/paraglide/messages.js";
  import Button from "$ui/shared/button.svelte";

  import EmailUpdateLink from "./email-update-link.svelte";
  import type { OpenEmailUpdates } from "./view-types.js";

  let {
    id,
    disabled,
    ...props
  }: { id: string; disabled: boolean } & (
    | { onopen: OpenEmailUpdates; scope?: never }
    | {
        onopen?: never;
        scope: { projectManagementSlugId: string; conversationSlugId?: string };
      }
  ) = $props();
</script>

<section
  {id}
  tabindex="-1"
  aria-labelledby={`${id}-heading`}
  class="
    grid shrink-0 gap-3 border-t border-sky-lighter py-6
    focus-visible:outline-2 focus-visible:-outline-offset-2
    focus-visible:outline-primary-base
  "
>
  <div class="grid gap-1">
    <h2 id={`${id}-heading`} class="text-lg/6 font-semibold text-ink-darker">
      {m.email_update_section()}
    </h2>
    <p class="text-ink-light">{m.email_update_settings_hint()}</p>
  </div>
  <div class="flex flex-wrap gap-2">
    {#if props.scope}
      <EmailUpdateLink {...props.scope} {disabled} view="new" />
      <EmailUpdateLink {...props.scope} {disabled} />
    {:else}
      <Button
        variant="solid"
        size="control"
        {disabled}
        onclick={() => {
          props.onopen("new");
        }}>{m.email_update_create()}</Button
      >
      <Button
        variant="neutral"
        size="control"
        {disabled}
        onclick={() => {
          props.onopen("sent");
        }}>{m.email_update_sent()}</Button
      >
    {/if}
  </div>
</section>
