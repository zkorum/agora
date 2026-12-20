<script lang="ts">
  import { DropdownMenu } from "bits-ui";

  import * as m from "#lib/paraglide/messages.js";
  import { getTextDirection } from "#lib/paraglide/runtime.js";
  import AnchoredPopupOverlay from "$ui/shared/anchored-popup-overlay.svelte";
  import { preserveModifiedLink } from "$ui/shared/menu-link.js";
  import { copyTextWithFeedback } from "$ui/shared/toast.js";

  import type { ParticipantOpinionMenuItem } from "./view-types.js";

  let {
    items,
    label,
  }: { items: readonly ParticipantOpinionMenuItem[]; label?: string } =
    $props();
  let trigger = $state.raw<HTMLButtonElement | null>(null);
  let openingDialog = false;
  let open = $state(false);
  const itemClass =
    "flex min-h-11 cursor-pointer items-center gap-2 rounded-lg px-3 py-2 data-disabled:cursor-not-allowed data-disabled:opacity-60 data-highlighted:bg-sky-lightest data-highlighted:outline-none";
  const presentation = {
    copy: { label: m.project_workspace_copy_link, icon: "icon-[lucide--link]" },
    report: {
      label: m.participant_statement_report,
      icon: "icon-[lucide--flag]",
    },
    edit: { label: m.authoring_edit_statement, icon: "icon-[lucide--pencil]" },
    withdraw: { label: m.submission_withdraw, icon: "icon-[lucide--undo-2]" },
    delete: {
      label: m.authoring_delete_statement,
      icon: "icon-[lucide--trash-2]",
    },
  };
</script>

{#if items.length}
  <DropdownMenu.Root bind:open dir={getTextDirection()}>
    <DropdownMenu.Trigger
      bind:ref={trigger}
      disabled={!trigger}
      aria-label={label ?? m.moderation_statement_actions()}
      class="
        inline-flex size-11 shrink-0 cursor-pointer items-center justify-center
        rounded-lg bg-transparent text-ink-light
        hover:bg-sky-lightest
        focus-visible:outline-2 focus-visible:outline-offset-2
        focus-visible:outline-primary-base
      "
      ><span class="icon-[lucide--ellipsis] size-5" aria-hidden="true"
      ></span></DropdownMenu.Trigger
    >
    <DropdownMenu.Portal to={trigger?.closest('[role="dialog"]') ?? undefined}>
      <AnchoredPopupOverlay {open} anchor={trigger} kind="menu" />
      <DropdownMenu.Content
        align="end"
        sideOffset={4}
        collisionPadding={8}
        dir={getTextDirection()}
        onCloseAutoFocus={(event) => {
          if (openingDialog) event.preventDefault();
          openingDialog = false;
        }}
        class="
          z-80 max-w-[calc(100vw-1rem)] min-w-44 rounded-xl border
          border-sky-lighter bg-sky-white p-1 text-sm wrap-anywhere
          text-ink-dark shadow-md
        "
      >
        {#each items as item, index (item.kind)}
          {#if item.kind === "viewOriginal"}
            <DropdownMenu.Item class={itemClass}>
              {#snippet child({ props })}
                <a
                  {...props}
                  href={item.href}
                  onclickcapture={preserveModifiedLink}
                  onkeydowncapture={preserveModifiedLink}
                >
                  <span
                    class="icon-[lucide--eye] size-4 shrink-0 text-ink-light"
                    aria-hidden="true"
                  ></span>
                  {m.polis_analysis_view_original_opinion()}
                </a>
              {/snippet}
            </DropdownMenu.Item>
          {:else}
            {@const choice = presentation[item.kind]}
            {#if item.kind === "delete" && index > 0}
              <DropdownMenu.Separator class="mx-2 my-1 h-px bg-sky-lighter" />
            {/if}
            <DropdownMenu.Item
              disabled={item.kind !== "copy" && item.disabled}
              class={[itemClass, item.kind === "delete" && "text-red-darkest"]}
              onSelect={() => {
                if (item.kind === "copy") {
                  void copyTextWithFeedback({
                    text: item.link,
                    successMessage: m.participant_share_copied(),
                    failureMessage: m.participant_statement_link_failed(),
                  });
                } else if (trigger) {
                  openingDialog = true;
                  item.open(trigger);
                }
              }}
            >
              <span
                class={[
                  choice.icon,
                  "size-4 shrink-0",
                  item.kind !== "delete" &&
                    item.kind !== "withdraw" &&
                    "text-ink-light",
                ]}
                aria-hidden="true"
              ></span>
              {item.kind === "copy"
                ? choice.label()
                : (item.label ?? choice.label())}
            </DropdownMenu.Item>
          {/if}
        {/each}
      </DropdownMenu.Content>
    </DropdownMenu.Portal>
  </DropdownMenu.Root>
{/if}
