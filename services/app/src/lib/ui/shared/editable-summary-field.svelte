<script lang="ts">
  import type { Snippet } from "svelte";
  import type { Attachment } from "svelte/attachments";

  import Button from "./button.svelte";
  import Icon from "./icon.svelte";

  let {
    variant,
    label,
    "aria-describedby": describedBy,
    onedit,
    titleRegionAttachment,
    children,
  }: {
    variant: "title" | "description" | "summary" | "add";
    label: string;
    "aria-describedby"?: string;
    onedit?: (event: MouseEvent) => void;
    titleRegionAttachment?: Attachment<HTMLDivElement>;
    children: Snippet;
  } = $props();

  function edit(event: MouseEvent & { currentTarget: HTMLButtonElement }) {
    // Give the dialog a return target even when a pointer click doesn't focus the button.
    event.currentTarget.focus({ preventScroll: true });
    onedit?.(event);
  }
</script>

<div
  {@attach titleRegionAttachment}
  class={[
    "relative isolate max-w-full min-w-0",
    variant === "description" ? "w-full" : "w-fit",
    onedit &&
      variant !== "add" &&
      `
        min-h-10 rounded-lg py-1 pe-10
        has-[button:hover]:bg-sky-lightest
      `,
  ]}
>
  {#if variant === "title"}
    <h1
      class="
        text-title-xs font-semibold wrap-anywhere text-ink-darker
        md:text-title-sm
      "
    >
      {@render children()}
    </h1>
  {:else if variant !== "add" || !onedit}
    <!-- Links remain independently focusable and clickable above the edit target. -->
    <div
      class="
        max-w-[76ch] text-base wrap-anywhere text-ink-light
        [&_a]:relative [&_a]:z-1
      "
    >
      {@render children()}
    </div>
  {/if}
  {#if onedit}
    <Button
      variant="unstyled"
      class={[
        `
          cursor-pointer rounded-lg text-ink-light
          focus-visible:outline-2 focus-visible:outline-offset-2
          focus-visible:outline-primary-base
        `,
        variant === "add"
          ? `
            inline-flex min-h-10 max-w-full items-center gap-2 ps-1 pe-2
            text-start text-sm
            hover:bg-sky-lightest
          `
          : "absolute inset-0 flex items-start justify-end p-2",
      ]}
      aria-label={label}
      aria-describedby={describedBy}
      aria-haspopup="dialog"
      onclick={edit}
    >
      {#if variant === "add"}<Icon name="plus" size={16} />{label}
      {:else}<span class="icon-[lucide--pencil] size-4" aria-hidden="true"
        ></span>{/if}
    </Button>
  {/if}
</div>
