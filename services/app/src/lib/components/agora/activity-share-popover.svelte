<script lang="ts">
  import * as m from "#lib/paraglide/messages.js";
  import type { LinkedConversationSource } from "$logic/agora/linked-conversation.js";
  import type { ParticipantDestination } from "$logic/agora/participant-paths.js";
  import Button from "$ui/shared/button.svelte";
  import Icon from "$ui/shared/icon.svelte";
  import Popover from "$ui/shared/popover.svelte";
  import SettingRow from "$ui/shared/setting-row.svelte";

  import ActivityChangeReview from "./activity-change-review.svelte";
  import type { ActivityChangeReviewHandle } from "./close-activity-selection.svelte.js";
  import ParticipantLinkActions from "./participant-link-actions.svelte";
  let {
    open = $bindable(false),
    status,
    title,
    mappings,
    destination,
    pending,
    dir,
    onstatus,
    onvisibility,
  }: {
    open?: boolean;
    status: "open" | "closed";
    title: string;
    mappings: readonly LinkedConversationSource[];
    destination: ParticipantDestination | undefined;
    pending: boolean;
    dir: "ltr" | "rtl";
    onstatus: (input: {
      status: "open" | "closed";
      closeMappingIds?: string[];
    }) => Promise<boolean>;
    onvisibility: (opener: HTMLElement) => void;
  } = $props();
  let triggerButton = $state.raw<HTMLButtonElement | null>(null),
    failed = $state(false);
  let acceptingSwitch = $state.raw<HTMLElement | null>(null);
  let revealSettings = false;
  let reviewReopening = false;
  let review: ActivityChangeReviewHandle | undefined;
  async function reopen() {
    const ids = await review?.choose({ rows: [], sources: mappings });
    if (!ids || pending || status !== "closed") return;
    const closeMappingIds = ids.filter((id) =>
      mappings.some((source) => source.id === id),
    );
    if (!(await onstatus({ status: "open", closeMappingIds }))) {
      failed = true;
      open = true;
    }
  }
  async function change(accepting: boolean) {
    if (pending) return;
    failed = false;
    if (accepting && mappings.length) {
      reviewReopening = true;
      open = false;
      return;
    }
    failed = !(await onstatus({ status: accepting ? "open" : "closed" }));
  }
</script>

<Popover
  label={m.project_detail_share()}
  bind:open
  bind:triggerRef={triggerButton}
  triggerProps={{
    "aria-label": m.project_detail_share(),
    class: "max-sm:gap-1 max-sm:px-2",
  }}
  onOpenChange={(next: boolean) => {
    if (next) failed = false;
  }}
  contentProps={{
    dir,
    class: "w-66 p-1",
    onOpenAutoFocus: (event: Event) => {
      if (acceptingSwitch) {
        event.preventDefault();
        acceptingSwitch.focus({ preventScroll: true });
      }
    },
    onCloseAutoFocus: (event: Event) => {
      if (reviewReopening) {
        event.preventDefault();
        reviewReopening = false;
        triggerButton?.focus({ preventScroll: true });
        void reopen();
        return;
      }
      if (revealSettings && triggerButton) {
        event.preventDefault();
        revealSettings = false;
        onvisibility(triggerButton);
      }
    },
  }}
>
  {#snippet trigger()}<Icon name="link" /><span class="max-sm:sr-only"
      >{m.project_detail_share()}</span
    ><span
      class={[
        "size-1.5 rounded-full",
        status === "open" ? "bg-green-base" : "bg-red-base",
      ]}
      aria-hidden="true"
    ></span>{/snippet}
  <SettingRow
    title={m.activity_accepting()}
    description={status === "open"
      ? m.conversation_status_open()
      : m.conversation_status_closed()}
    icon="message"
    bind:ref={acceptingSwitch}
    switchProps={{ "aria-disabled": pending, "aria-busy": pending }}
    bind:checked={
      () => status === "open",
      (checked: boolean) => {
        void change(checked);
      }
    }
  />
  {#if failed}<p role="alert" class="p-2 text-sm text-red-darkest">
      {m.authoring_action_failed()}
    </p>{/if}
  <div class="grid gap-2 py-1">
    <ParticipantLinkActions
      {destination}
      {open}
      source="workspace"
      onclose={() => (open = false)}
    />
  </div>
  <div class="border-t border-sky-lighter pt-1">
    <Button
      variant="quiet"
      size="control"
      class="w-full justify-start"
      disabled={pending}
      onclick={() => {
        revealSettings = true;
        open = false;
      }}
      ><Icon name="globe" size={16} />{m.activity_visibility_settings()}</Button
    >
  </div>
</Popover>
<ActivityChangeReview
  bind:this={review}
  {dir}
  title={m.project_conversation_actions_reopen()}
  description={m.project_conversation_actions_reopen_confirm({ title })}
  action={m.project_conversation_actions_reopen()}
/>
