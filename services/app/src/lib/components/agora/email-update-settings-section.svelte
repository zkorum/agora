<script lang="ts">
  import * as m from "#lib/paraglide/messages.js";
  import Button from "$ui/shared/button.svelte";

  import type { OpenEmailUpdates } from "./view-types.js";

  let {
    id,
    disabled,
    onopen,
  }: {
    id: string;
    disabled: boolean;
    onopen: OpenEmailUpdates;
  } = $props();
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
    <Button
      variant="solid"
      size="control"
      {disabled}
      onclick={() => {
        onopen("new");
      }}>{m.email_update_create()}</Button
    >
    <Button
      variant="neutral"
      size="control"
      {disabled}
      onclick={() => {
        onopen("sent");
      }}>{m.email_update_sent()}</Button
    >
  </div>
</section>
