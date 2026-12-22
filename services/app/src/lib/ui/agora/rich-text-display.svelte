<script lang="ts">
  import { getProjectBodyDisplayHtml } from "$logic/agora/project-rich-text.js";
  import { newTabTarget } from "$ui/shared/link-target.js";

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

  function updateLinkTargets(container: HTMLDivElement) {
    if (!sanitizedHtml.includes("<a ")) return;
    for (const link of container.querySelectorAll("a")) {
      const target = newTabTarget(link);
      if (target) link.target = target;
      else link.removeAttribute("target");
    }
  }
</script>

{#if sanitizedHtml}
  <!-- Render only sanitized and safely linkified rich text. -->
  <div
    {@attach updateLinkTargets}
    dir="auto"
    class={["agora-rich-text wrap-anywhere", presentations[presentation]]}
    >{@html sanitizedHtml}</div
  >
{/if}
