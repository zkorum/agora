<script lang="ts">
  import type { ProjectOrganization } from "$logic/agora/project-creation.js";
  import { fileImagePreview } from "$logic/shared/file-image-preview.js";
  import Avatar from "$ui/shared/avatar.svelte";

  let {
    organization,
    logoFile,
    compact = false,
    markOnly = false,
  }: {
    organization: ProjectOrganization;
    logoFile?: File;
    compact?: boolean;
    markOnly?: boolean;
  } = $props();
</script>

{#if logoFile ?? organization.logo}
  <span
    class={[
      "inline-flex min-w-0 items-center",
      compact ? "gap-2 text-sm/none-base font-normal text-ink-light" : "gap-3",
    ]}
  >
    <span
      class={[
        "grid shrink-0 place-items-center border-[0.5px] border-black/10",
        compact ? "size-5 rounded-sm" : "size-8 rounded-lg",
        logoFile
          ? "overflow-hidden bg-sky-white"
          : organization.logo?.tone === "coral"
            ? "bg-(--organization-coral)"
            : "bg-primary-base",
      ]}
      >{#if logoFile}<img
          class="size-full object-contain"
          alt=""
          {@attach fileImagePreview(logoFile)}
        />
      {:else if organization.logo}<img
          class={[
            "object-contain",
            compact && !organization.logo.compactSrc
              ? "max-h-[70%] max-w-[70%]"
              : "max-h-full max-w-full",
          ]}
          src={compact
            ? (organization.logo.compactSrc ?? organization.logo.src)
            : organization.logo.src}
          alt=""
        />{/if}</span
    >
    {#if !markOnly}<span>{organization.name}</span>{/if}
  </span>
{:else}
  <span
    class={[
      "min-w-0",
      compact
        ? `
          [--avatar-gap:8px] [--avatar-initials-size:8px] [--avatar-radius:4px]
          [--avatar-size:20px]
        `
        : "[--avatar-gap:12px] [--avatar-size:32px]",
      markOnly && "[--avatar-copy-display:none]",
    ]}
    ><Avatar
      copyClass={compact
        ? "text-sm/none-base font-normal text-ink-light"
        : "text-base"}
      author={{
        name: organization.name,
        initials: organization.initials,
        detail: "",
      }}
    /></span
  >
{/if}
