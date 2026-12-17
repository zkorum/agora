<script lang="ts">
  import * as m from "#lib/paraglide/messages.js";
  import Button from "$ui/shared/button.svelte";

  import {
    getActivityPreviewVisit,
    hasActivityPreviewVisit,
  } from "./activity-preview-visit.svelte.js";

  const visit = hasActivityPreviewVisit()
    ? getActivityPreviewVisit()
    : undefined;
  let {
    onkeep,
    form,
    disabled = false,
  }: (
    { onkeep: () => void; form?: never } | { form: string; onkeep?: never }
  ) & { disabled?: boolean } = $props();
</script>

<Button
  variant={form ? "solid" : "neutral"}
  type={form ? "submit" : "button"}
  {form}
  size="control"
  {disabled}
  onclick={() => {
    visit?.requestFocus("preview");
    onkeep?.();
  }}>{m.activity_preview_keep()}</Button
>
