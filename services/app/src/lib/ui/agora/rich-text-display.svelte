<script lang="ts">
  import { getProjectBodyDisplayHtml } from "$logic/agora/project-rich-text.js";

  const presentations = {
    description: "text-ink-light",
    statement: "text-statement text-ink-base",
    inherit: "",
  };
  let {
    html,
    presentation = "description",
  }: { html: string; presentation?: keyof typeof presentations } = $props();
  const sanitizedHtml = $derived(getProjectBodyDisplayHtml(html));
</script>

{#if sanitizedHtml}
  <!-- Render only sanitized and safely linkified rich text. -->
  <div
    dir="auto"
    class={["agora-rich-text wrap-anywhere", presentations[presentation]]}
    >{@html sanitizedHtml}</div
  >
{/if}
