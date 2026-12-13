<script lang="ts">
  import { createAvatar } from "@dicebear/core";
  import * as thumbs from "@dicebear/thumbs";
  import type { Snippet } from "svelte";

  let {
    seed,
    imageUrl,
    children,
    compactBallot = false,
    size = "size-9",
  }: {
    seed: string | undefined;
    imageUrl?: string;
    children?: Snippet;
    compactBallot?: boolean;
    size?: "size-9" | "size-8" | "size-5" | "size-4";
  } = $props();

  let avatar = $derived(
    seed
      ? createAvatar(thumbs, { seed, size: 36, radius: 35 }).toDataUri()
      : imageUrl,
  );
</script>

{#if avatar}
  <img
    src={avatar}
    alt=""
    width="36"
    height="36"
    referrerpolicy="no-referrer"
    class={[
      size,
      "shrink-0",
      imageUrl && "rounded-[35%] object-contain",
      compactBallot && "compact-ballot:size-6",
    ]}
    onerror={() => (avatar = undefined)}
  />
{:else}
  <span
    aria-hidden="true"
    class={[
      `
        grid shrink-0 place-items-center rounded-[35%] bg-sky-lighter text-xs
        text-ink-light
      `,
      size,
      compactBallot && "compact-ballot:size-6",
    ]}>{@render children?.()}</span
  >
{/if}
