<script lang="ts">
  import * as m from "#lib/paraglide/messages.js";
  import { page } from "$app/state";
  import WorkspacePageHeading from "$components/agora/workspace-page-heading.svelte";
</script>

<section class="mx-auto grid w-full max-w-240 gap-4 p-6">
  <WorkspacePageHeading
    title={page.status === 404
      ? m.participant_conversation_not_found()
      : m.participant_conversation_load_error()}
  />
</section>
