<script lang="ts">
  import type { ComponentProps } from "svelte";

  import * as m from "#lib/paraglide/messages.js";
  import ActivitySkeleton from "$ui/agora/activity-skeleton.svelte";
  import Button from "$ui/shared/button.svelte";

  import type ParticipantActivityAnalysis from "./participant-activity-analysis.svelte";

  let props: ComponentProps<typeof ParticipantActivityAnalysis> = $props();
  let attempt = $state(0);
</script>

{#key attempt}
  {#await import("./participant-activity-analysis.svelte")}
    <ActivitySkeleton view="analysis" />
  {:then { default: ActivityAnalysis }}
    <ActivityAnalysis {...props} />
  {:catch}
    <p role="alert">{m.authoring_action_failed()}</p>
    <Button variant="neutral" size="control" onclick={() => attempt++}
      >{m.project_create_retry()}</Button
    >
  {/await}
{/key}
