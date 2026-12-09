<script lang="ts">
  import type { ComponentProps } from "svelte";

  import * as m from "#lib/paraglide/messages.js";
  import Button from "$ui/shared/button.svelte";
  import Spinner from "$ui/shared/spinner.svelte";

  import type ParticipantActivityAnalysis from "./participant-activity-analysis.svelte";

  let props: ComponentProps<typeof ParticipantActivityAnalysis> = $props();
  let attempt = $state(0);
</script>

{#key attempt}
  {#await import("./participant-activity-analysis.svelte")}
    <div role="status" aria-label={m.draft_preview_analysis()}><Spinner /></div>
  {:then { default: ActivityAnalysis }}
    <ActivityAnalysis {...props} />
  {:catch}
    <p role="alert">{m.authoring_action_failed()}</p>
    <Button variant="neutral" size="control" onclick={() => attempt++}
      >{m.project_create_retry()}</Button
    >
  {/await}
{/key}
