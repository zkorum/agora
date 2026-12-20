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
    size?: "compact" | "summary" | "default" | "tile";
  } = $props();
  let image = $derived(credit.image);
  const sizes = {
    compact: "size-7 text-xs",
    summary: "size-7 text-xs @sm/credits:size-9",
    default: "size-9 text-xs",
    tile: "size-14 text-lg",
  };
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
  const displayedInitials = $derived(
    size === "summary" ? Array.from(initials).slice(0, 2).join("") : initials,
  );
</script>

<span
  aria-hidden="true"
  class={[
    `
      grid shrink-0 grid-cols-1 grid-rows-1 place-items-center overflow-hidden
      rounded-lg border font-semibold
    `,
    sizes[size],
    size === "summary" && (credit.logoFile || image)
      ? "border-sky-lighter bg-sky-white p-0.75"
      : [
          "border-sky-light",
          image && credit.tone === "coral"
            ? "bg-(--organization-coral)"
            : image && credit.tone === "primary"
              ? "bg-primary-base"
              : "bg-primary-lightest text-primary-dark",
        ],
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
      class={size === "summary"
        ? "size-full object-contain"
        : "max-h-[80%] max-w-[80%] object-contain"}
      src={image}
      alt=""
      referrerpolicy="no-referrer"
      onerror={() => (image = undefined)}
    />
  {:else}
    {displayedInitials}
  {/if}
</span>
