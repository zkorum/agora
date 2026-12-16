<script lang="ts">
  import * as m from "#lib/paraglide/messages.js";
  import Button from "$ui/shared/button.svelte";

  import { emailUpdateHref } from "./email-update-navigation.js";

  let {
    projectSlugId,
    conversationSlugId,
    view,
    shortcut = false,
    disabled = false,
  }: {
    projectSlugId: string;
    conversationSlugId?: string;
    view?: "new";
    shortcut?: boolean;
    disabled?: boolean;
  } = $props();

  const href = $derived(
    emailUpdateHref({
      projectSlugId,
      conversationSlugId,
      view,
      suggested: shortcut && conversationSlugId !== undefined,
    }),
  );
  const label = $derived(
    view === "new" ? m.email_update_create() : m.email_update_sent(),
  );
</script>

<Button
  {href}
  {disabled}
  aria-label={shortcut ? label : undefined}
  title={shortcut ? label : undefined}
  variant={shortcut || !view ? "neutral" : "solid"}
  size={shortcut ? "icon" : "control"}
>
  {#if shortcut}
    <span class="icon-[lucide--mail] size-5" aria-hidden="true"></span>
  {:else}
    {label}
  {/if}
</Button>
