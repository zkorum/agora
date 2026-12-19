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
    link,
    dir,
    response = false,
    action,
    actionDisabled = false,
    onModerateParticipant,
  }: {
    text?: string;
    link?: string;
    dir: "ltr" | "rtl";
    response?: boolean;
    action?: OpinionReviewAction;
    actionDisabled?: boolean;
    onModerateParticipant?: (opener: HTMLElement) => void;
  } = $props();

  interface DialogAction {
    kind: "content" | "participant";
    label: string;
    icon: string;
    disabled: boolean;
    onopen: (opener: HTMLElement) => void;
  }

  function moderateLabel() {
    if (!link) return m.moderation_moderate();
    return response
      ? m.moderation_moderate_response()
      : m.moderation_moderate_statement();
  }

  const dialogs = $derived.by(() => {
    const choices: DialogAction[] = [];
    if (action) {
      const undo = action.kind === "undo";
      choices.push({
        kind: "content",
        label: undo ? m.moderation_undo() : moderateLabel(),
        icon: undo
          ? "icon-[lucide--undo-2] rtl:-scale-x-100"
          : "icon-[lucide--sword] -scale-x-100",
        disabled: actionDisabled,
        onopen: action.onopen,
      });
    }
    if (onModerateParticipant) {
      choices.push({
        kind: "participant",
        label: m.participant_moderation_title(),
        icon: "icon-[lucide--user-round-cog]",
        disabled: false,
        onopen: onModerateParticipant,
      });
    }
    return choices;
  });

  const triggerClass =
    "inline-flex min-h-8.5 cursor-pointer items-center justify-center rounded-lg border border-sky-lighter bg-sky-white p-2 hover:bg-sky-lightest focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary-base disabled:cursor-not-allowed disabled:opacity-60 pointer-coarse:min-h-11 pointer-coarse:min-w-11";
  const itemClass =
    "flex min-h-11 cursor-pointer items-center gap-2 rounded-lg px-3 py-2 wrap-anywhere data-disabled:cursor-not-allowed data-disabled:opacity-60 data-highlighted:bg-sky-lightest data-highlighted:outline-none";
  let open = $state(false);
  let trigger = $state.raw<HTMLButtonElement | null>(null);
  let openingDialog = false;
</script>

{#snippet dialogLabel(choice: DialogAction, compact = false)}
  <span
    class={["size-4 shrink-0 text-sky-dark", choice.icon]}
    aria-hidden="true"
  ></span><span class={compact ? "@max-2xl/moderation:sr-only" : undefined}
    >{choice.label}</span
  >
{/snippet}

<div class="ms-auto flex min-w-0 flex-wrap items-center justify-end gap-2">
  {#each dialogs as choice (choice.kind)}
    <Button
      variant="unstyled"
      class={[
        triggerClass,
        `
          max-w-full gap-2 text-sm/snug font-medium tracking-ui wrap-anywhere
          text-ink-base
        `,
      ]}
      title={choice.label}
      aria-haspopup="dialog"
      disabled={choice.disabled}
      onclick={(event: MouseEvent & { currentTarget: HTMLElement }) => {
        choice.onopen(event.currentTarget);
      }}
    >
      {@render dialogLabel(choice, true)}
    </Button>
  {/each}
  {#if Boolean(link) || text !== undefined}
    <DropdownMenu.Root {dir} bind:open>
      <DropdownMenu.Trigger
        bind:ref={trigger}
        disabled={!trigger}
        aria-label={response
          ? m.abuse_actions()
          : m.moderation_statement_actions()}
        class={[triggerClass, "w-8.5 text-sky-dark"]}
      >
        <Icon name="more" size={16} />
      </DropdownMenu.Trigger>
      <DropdownMenu.Portal
        to={trigger?.closest('[role="dialog"]') ?? undefined}
      >
        <AnchoredPopupOverlay {open} anchor={trigger} kind="menu" />
        <DropdownMenu.Content
          {dir}
          align="end"
          sideOffset={4}
          collisionPadding={8}
          onCloseAutoFocus={(event) => {
            if (openingDialog) event.preventDefault();
            openingDialog = false;
          }}
          class="
            z-80 max-h-(--bits-dropdown-menu-content-available-height)
            max-w-[calc(100vw-16px)] min-w-44 overflow-y-auto rounded-xl border
            border-sky-lighter bg-sky-white p-1 text-sm text-ink-dark shadow-md
          "
        >
          {#if link}
            {@const url = link}
            <DropdownMenu.Item
              class={itemClass}
              onSelect={() => {
                void copyTextWithFeedback({
                  text: url,
                  successMessage: m.participant_share_copied(),
                  failureMessage:
                    text === undefined
                      ? m.authoring_action_failed()
                      : m.participant_statement_link_failed(),
                });
              }}
            >
              <span
                class="icon-[lucide--link] size-4 shrink-0"
                aria-hidden="true"
              ></span>
              {m.project_workspace_copy_link()}
            </DropdownMenu.Item>
          {/if}
          {#if text !== undefined}
            {@const statement = text}
            <DropdownMenu.Item
              class={itemClass}
              onSelect={() => {
                void copyTextWithFeedback({
                  text: statement,
                  successMessage: m.moderation_statement_copied(),
                  failureMessage: m.moderation_copy_failed(),
                });
              }}
            >
              <span
                class="icon-[lucide--copy] size-4 shrink-0"
                aria-hidden="true"
              ></span>
              {m.moderation_copy_statement()}
            </DropdownMenu.Item>
          {/if}
          {#if link}
            {#each dialogs as choice (choice.kind)}
              <DropdownMenu.Item
                class={itemClass}
                aria-haspopup="dialog"
                disabled={choice.disabled}
                onSelect={() => {
                  if (!trigger) return;
                  openingDialog = true;
                  choice.onopen(trigger);
                }}
              >
                {@render dialogLabel(choice)}
              </DropdownMenu.Item>
            {/each}
          {/if}
        </DropdownMenu.Content>
      </DropdownMenu.Portal>
    </DropdownMenu.Root>
  {/if}
</div>
