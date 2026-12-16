<script lang="ts">
  import * as m from "#lib/paraglide/messages.js";
</script>

<svelte:head>
  <meta name="robots" content="noindex" />
</svelte:head>

<div
  id="activity-preview-root"
  class="h-(--viewport-height) bg-sky-off-white font-sans text-ink-dark"
>
  <p role="alert" class="p-4">{m.authoring_action_failed()}</p>
</div>
