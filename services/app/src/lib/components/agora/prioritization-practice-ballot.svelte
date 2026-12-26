<script lang="ts">
  import * as m from "#lib/paraglide/messages.js";
  import { encodePlainText } from "$logic/agora/prioritization-item.js";
  import type { PrioritizationMethod } from "$logic/agora/prioritization-method.js";
  import { prioritizationMethodLabel } from "$ui/agora/prioritization-method.js";

  import ParticipantComparisonVoting from "./participant-comparison-voting.svelte";
  import QvAllocationEditor from "./qv-allocation-editor.svelte";

  let {
    method,
    paused,
    onback,
  }: {
    method: PrioritizationMethod;
    paused: boolean;
    onback: () => void;
  } = $props();

  const items = $derived(
    [m.demo_trees(), m.demo_buses(), m.demo_crossings(), m.demo_benches()].map(
      (text, i) => ({
        id: String(i),
        content: encodePlainText(text),
        identity: { kind: "seed" as const },
      }),
    ),
  );
  const qvRows = $derived(
    items.slice(0, 3).map((item) => ({ ...item, votes: 0 })),
  );
  let qvComplete = $state(false);
  const completion = $derived({
    title: m.authoring_example_complete(),
    description: m.authoring_method_preview_complete_help(),
    action: { label: m.authoring_back_to_methods(), onclick: onback },
  });
</script>

{#if method === "qv"}
  <QvAllocationEditor
    rows={qvRows}
    allowOpposition
    mode={qvComplete
      ? { kind: "submitted", completion }
      : { kind: "editing", onsubmit: () => (qvComplete = true) }}
  />
{:else}
  <section aria-label={prioritizationMethodLabel(method)}>
    <ParticipantComparisonVoting
      {method}
      {items}
      {completion}
      {paused}
      participation={{ kind: "practice" }}
    />
  </section>
{/if}
