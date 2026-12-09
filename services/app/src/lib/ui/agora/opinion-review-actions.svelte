<script lang="ts">
  import { DropdownMenu } from "bits-ui";

  import * as m from "#lib/paraglide/messages.js";
  import AnchoredPopupOverlay from "$ui/shared/anchored-popup-overlay.svelte";
  import Button from "$ui/shared/button.svelte";
  import Icon from "$ui/shared/icon.svelte";
  import { copyTextWithFeedback } from "$ui/shared/toast.js";

  import type { OpinionReviewAction } from "./view-types.js";

  let {
    text,
    dir,
    action,
  }: {
    text: string;
    dir: "ltr" | "rtl";
    action?: OpinionReviewAction;
  } = $props();
  const triggerClass =
    "inline-flex min-h-8.5 cursor-pointer items-center justify-center rounded-lg border border-sky-lighter bg-sky-white p-2 hover:bg-sky-lightest focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary-base pointer-coarse:min-h-11 pointer-coarse:min-w-11";
  let open = $state(false);
  let trigger = $state<HTMLButtonElement | null>(null);
</script>

<div class="ms-auto flex flex-wrap items-center gap-2">
  {#if action}
    <Button
      variant="unstyled"
      class={[
        triggerClass,
        "gap-2 text-sm/none-sm font-medium tracking-ui text-ink-base",
      ]}
      aria-haspopup="dialog"
      onclick={(event: MouseEvent & { currentTarget: HTMLElement }) => {
        action.onopen(event.currentTarget);
      }}
      ><span
        class={[
          "size-4 text-sky-dark",
          action.kind === "moderate"
            ? "icon-[lucide--sword] -scale-x-100"
            : `
              icon-[lucide--undo-2]
              rtl:-scale-x-100
            `,
        ]}
        aria-hidden="true"
      ></span>{action.kind === "moderate"
        ? m.moderation_moderate()
        : m.moderation_undo()}</Button
    >
  {/if}
  <DropdownMenu.Root {dir} bind:open>
    <DropdownMenu.Trigger
      bind:ref={trigger}
      aria-label={m.moderation_statement_actions()}
      class={[triggerClass, "w-8.5 text-sky-dark"]}
    >
      <Icon name="more" size={16} />
    </DropdownMenu.Trigger>
    <DropdownMenu.Portal>
      <AnchoredPopupOverlay {open} anchor={trigger} kind="menu" />
      <DropdownMenu.Content
        {dir}
        align="end"
        sideOffset={4}
        collisionPadding={8}
        class="
          z-80 max-w-[calc(100vw-16px)] min-w-44 rounded-xl border
          border-sky-lighter bg-sky-white p-1 text-sm text-ink-dark shadow-md
        "
      >
        <DropdownMenu.Item
          class="
            flex cursor-pointer items-center gap-2 rounded-lg px-3 py-2
            data-highlighted:bg-sky-lightest data-highlighted:outline-none
          "
          onSelect={() => {
            void copyTextWithFeedback({
              text,
              successMessage: m.moderation_statement_copied(),
              failureMessage: m.moderation_copy_failed(),
            });
          }}
        >
          <span class="icon-[lucide--copy] size-4 shrink-0" aria-hidden="true"
          ></span>
          {m.moderation_copy_statement()}
        </DropdownMenu.Item>
      </DropdownMenu.Content>
    </DropdownMenu.Portal>
  </DropdownMenu.Root>
</div>
