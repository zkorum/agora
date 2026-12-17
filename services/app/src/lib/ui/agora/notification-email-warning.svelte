<script lang="ts">
  import * as m from "#lib/paraglide/messages.js";
  import Icon from "$ui/shared/icon.svelte";

  const titleId = $props.id();
</script>

<aside
  aria-labelledby={titleId}
  class="
    flex items-start gap-3 rounded-xl border border-yellow-lighter
    bg-yellow-lightest p-3 text-yellow-darkest
  "
>
  <Icon name="mail" size={20} />
  <div class="grid min-w-0 gap-1">
    <h2 id={titleId} class="text-sm font-semibold"
      >{m.notification_add_email()}</h2
    >
    <p class="text-sm">{m.notification_add_email_description()}</p>
  </div>
</aside>
