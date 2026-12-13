<script lang="ts">
  import * as m from "#lib/paraglide/messages.js";

  let { html }: { html: string } = $props();
</script>

<iframe
  title={m.email_update_compose_preview()}
  srcdoc={html}
  sandbox=""
  referrerpolicy="no-referrer"
  class="
    h-[min(70vh,44rem)] w-full rounded-xl border border-sky-lighter bg-sky-white
  "
></iframe>
