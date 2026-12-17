<script lang="ts">
  import type { Snippet } from "svelte";

  import Icon from "./icon.svelte";
  import type { IconName } from "./view-types.js";

  let {
    title,
    description,
    icon,
    variant = "default",
    actions,
  }: {
    title: string;
    description?: string;
    icon?: IconName;
    variant?: "default" | "completion";
    actions?: Snippet;
  } = $props();

  const completion = $derived(variant === "completion");
</script>

<div
  class={[
    "flex flex-col items-center border border-sky-lighter text-center",
    completion
      ? "min-h-43 rounded-3xl bg-sky-white px-4 py-8"
      : "gap-3.5 rounded-xl border-dashed px-6 py-14",
    !description && "justify-center",
  ]}
>
  <span
    class={[
      "grid place-items-center",
      completion
        ? "size-9 rounded-full bg-primary-lightest text-primary-base"
        : "size-14 rounded-2xl bg-sky-lightest text-ink-light",
    ]}
    ><Icon
      name={icon ?? (completion ? "check" : "folder")}
      size={completion ? 24 : 28}
    /></span
  >
  <h3
    class={[
      "font-semibold",
      completion ? "mt-3 text-base text-primary-base" : "text-lg text-ink-dark",
    ]}>{title}</h3
  >
  {#if description}
    <p class={["max-w-95 text-sm text-ink-light", completion && "mt-0.5"]}
      >{description}</p
    >
  {/if}
  {#if actions}<div class="max-w-full">{@render actions()}</div>{/if}
</div>
