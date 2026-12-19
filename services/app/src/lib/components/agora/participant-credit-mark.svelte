<script lang="ts">
  import type { ParticipantProject } from "#lib/api/agora/participant-project.js";
  import { fileImagePreview } from "$logic/shared/file-image-preview.js";

  let {
    credit,
    size = "default",
  }: {
    credit: Pick<
      ParticipantProject["credits"][number],
      "name" | "image" | "tone" | "initials"
    > & { logoFile?: File };
    size?: "compact" | "default" | "tile";
  } = $props();
  let image = $derived(credit.image);
  const initials = $derived(
    credit.initials ??
      credit.name
        .trim()
        .split(/\s+/u)
        .slice(0, 2)
        .map((word) => Array.from(word)[0])
        .join("")
        .toUpperCase(),
  );
</script>

<span
  aria-hidden="true"
  class={[
    `
      grid shrink-0 grid-cols-1 grid-rows-1 place-items-center overflow-hidden
      rounded-lg border border-sky-light font-semibold
    `,
    size === "tile"
      ? "size-14 text-lg"
      : size === "compact"
        ? "size-7 text-xs"
        : "size-9 text-xs",
    image && credit.tone === "coral"
      ? "bg-(--organization-coral)"
      : image && credit.tone === "primary"
        ? "bg-primary-base"
        : "bg-primary-lightest text-primary-dark",
  ]}
>
  {#if credit.logoFile}
    <img
      class="size-full object-contain"
      alt=""
      {@attach fileImagePreview(credit.logoFile)}
    />
  {:else if image}
    <img
      class="max-h-[80%] max-w-[80%] object-contain"
      src={image}
      alt=""
      referrerpolicy="no-referrer"
      onerror={() => (image = undefined)}
    />
  {:else}
    {initials}
  {/if}
</span>
