<script lang="ts">
  import type { Snippet } from "svelte";

  import * as m from "#lib/paraglide/messages.js";

  interface Props {
    description: string;
    targetTitle?: string;
    children?: Snippet;
  }

  let { description, targetTitle, children }: Props = $props();
</script>

<div class="mt-3 grid min-w-0 grid-cols-1 gap-3 text-start wrap-anywhere">
  {#if targetTitle !== undefined}
    <strong dir="auto">
      {targetTitle.trim() || m.project_workspace_activity_untitled()}
    </strong>
  {/if}
  <p>{description}</p>
  {@render children?.()}
  <p class="flex items-start gap-2 font-semibold text-red-darkest">
    <span
      aria-hidden="true"
      class="mt-0.5 icon-[lucide--triangle-alert] size-4 shrink-0"
    ></span>
    <span class="min-w-0">{m.workspace_delete_irreversible()}</span>
  </p>
</div>
