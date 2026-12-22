<script lang="ts">
  import type { ParticipantProject } from "#lib/api/agora/participant-project.js";
  import { fileImagePreview } from "$logic/shared/file-image-preview.js";

  import { organizationImageFallback } from "./organization-image.js";

  let {
    credit,
    size = "default",
  }: {
    credit: Pick<
      ParticipantProject["credits"][number],
      "name" | "image" | "initials"
    > & { logoFile?: File };
    size?: "compact" | "summary" | "default" | "detail" | "tile";
  } = $props();
  let image = $derived(credit.logoFile ?? credit.image);
  const sizes = $derived({
    compact: "size-7 text-xs",
    summary: "size-7 text-xs @sm/credits:size-9",
    default: "size-9 text-xs",
    detail: image ? "h-12 w-fit max-w-20 min-w-12" : "size-12 text-base",
    tile: image
      ? "h-14 w-fit max-w-[min(7rem,100%)] min-w-14"
      : "size-14 text-lg",
  });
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
      inline-flex shrink-0 items-center justify-center rounded-lg border
      font-semibold
    `,
    sizes[size],
    image
      ? "border-sky-lighter bg-sky-white p-0.75"
      : "overflow-hidden border-sky-light bg-primary-lightest text-primary-dark",
  ]}
>
  {#if image}
    {#key image}
      <img
        class="h-full w-auto max-w-full min-w-0 object-contain"
        src={typeof image === "string" ? image : undefined}
        alt=""
        referrerpolicy="no-referrer"
        {@attach typeof image === "string"
          ? undefined
          : fileImagePreview(image)}
        {@attach organizationImageFallback(() => (image = undefined))}
      />
    {/key}
  {:else}
    {displayedInitials}
  {/if}
</span>
