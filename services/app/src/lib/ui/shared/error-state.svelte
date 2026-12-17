<script lang="ts">
  import * as m from "#lib/paraglide/messages.js";
  import { browser } from "$app/env";

  import Button from "./button.svelte";

  let {
    title,
    description,
    href,
    label,
    retry,
    loading = false,
    missing = false,
  }: {
    title: string;
    description?: string;
    href?: string;
    label?: string;
    retry?: () => void;
    loading?: boolean;
    missing?: boolean;
  } = $props();
</script>

<div
  class="
    @container mx-auto flex w-full max-w-xl flex-col items-center px-4 py-10
    text-center wrap-anywhere
  "
>
  <div aria-hidden="true" class="pointer-events-none relative mb-6 size-16">
    <span class="absolute inset-0 -rotate-12 rounded-2xl gradient-primary"
    ></span>
    <span
      class="
        absolute inset-0 grid rotate-6 place-items-center rounded-2xl border
        border-gradient-border-light-purple text-primary-dark shadow-md
        gradient-secondary
      "
    >
      <span
        class={[
          "size-9 -rotate-6",
          missing
            ? "icon-[lucide--message-circle-question-mark]"
            : "icon-[lucide--cloud-off]",
        ]}
      ></span>
    </span>
  </div>
  <h1
    class="
      text-title-sm font-bold text-balance text-ink-darkest
      @sm:text-title-md
    "
  >
    {title}
  </h1>
  {#if description}
    <p class="mt-3 max-w-md text-pretty text-ink-base">{description}</p>
  {/if}
  {#if retry !== undefined || (href && label)}
    <div class="mt-6 flex max-w-full flex-wrap justify-center gap-3">
      {#if retry}
        <Button
          size="control"
          class="min-h-11 max-w-full whitespace-normal"
          onclick={retry}
          disabled={!browser}
          {loading}
        >
          {#if !loading}
            <span
              class="icon-[lucide--rotate-cw] size-4 shrink-0"
              aria-hidden="true"
            ></span>
          {/if}
          {m.auth_retry()}
        </Button>
      {/if}
      {#if href && label}
        <Button
          {href}
          variant={retry ? "neutral" : "primary"}
          size="control"
          class="min-h-11 max-w-full whitespace-normal"
          trailingIcon="icon-[lucide--arrow-right] size-4 shrink-0 rtl:rotate-180"
        >
          {label}
        </Button>
      {/if}
    </div>
  {/if}
</div>
