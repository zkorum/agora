<script lang="ts">
  import type { Snippet } from "svelte";

  import * as m from "#lib/paraglide/messages.js";

  let {
    href,
    class: className,
    children,
  }: {
    href: string;
    class?: string;
    children: Snippet;
  } = $props();

  const hintId = $props.id();
</script>

<a
  {href}
  target="_blank"
  rel="noopener noreferrer"
  aria-describedby={hintId}
  class={className}
>
  {@render children()}<span aria-hidden="true" class="whitespace-nowrap"
    >&nbsp;<span
      class="icon-[lucide--external-link] size-[0.9em] align-[-0.05em]"
    ></span></span
  >
</a>
<span id={hintId} class="sr-only">{m.project_credits_external_hint()}</span>
