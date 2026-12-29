<script lang="ts">
  import * as m from "#lib/paraglide/messages.js";

  import Button from "./button.svelte";
  import type { ButtonNativeProps } from "./view-types.js";

  let {
    topic,
    ref = $bindable(null),
    class: className,
    ...button
  }: Omit<ButtonNativeProps, "children" | "variant" | "size"> & {
    topic: string;
  } = $props();
</script>

<Button
  {...button}
  bind:ref
  aria-label={m.analysis_learn_more_about({ topic })}
  variant="unstyled"
  class={[
    `
      inline-flex min-h-11 max-w-full cursor-pointer items-center justify-center
      gap-1 rounded-lg px-2 text-start text-sm wrap-anywhere text-ink-light
      hover:text-primary-dark hover:underline hover:underline-offset-2
      focus-visible:outline-2 focus-visible:-outline-offset-2
      focus-visible:outline-primary-base
      disabled:cursor-not-allowed disabled:opacity-60
      @max-md/contextual-help:min-w-11
    `,
    className,
  ]}
>
  <span aria-hidden="true" class="icon-[lucide--circle-help] size-3.5 shrink-0"
  ></span>
  <span class="@max-md/contextual-help:hidden">{m.analysis_learn_more()}</span>
</Button>
