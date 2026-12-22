<script lang="ts">
  import type { Snippet } from "svelte";

  import * as m from "#lib/paraglide/messages.js";
  import type { CloseActionMenu } from "$ui/agora/view-types.js";
  import Button from "$ui/shared/button.svelte";
  import SettingRow from "$ui/shared/setting-row.svelte";

  import ManagementSharePopover from "./management-share-popover.svelte";
  import type { ActivityShare } from "./management-toolbar.js";

  let {
    activity,
    settingsHref,
    triggerRef = $bindable(null),
  }: {
    activity: ActivityShare;
    settingsHref: string;
    triggerRef?: HTMLButtonElement | null;
  } = $props();
</script>

<ManagementSharePopover
  title={activity.title}
  destination={{
    kind: "activity",
    conversationSlugId: activity.conversationSlugId,
    publicSlug: activity.publicSlug,
    status: activity.status,
  }}
  bind:triggerRef
>
  {#snippet children(links: Snippet, close: CloseActionMenu)}
    <div class="grid gap-0.5 p-1">
      {#if activity.status === "unknown"}
        <Button
          variant="neutral"
          size="control"
          disabled={activity.busy}
          onclick={() => {
            close(activity.changeLifecycle);
          }}>{m.project_create_check_again()}</Button
        >
      {:else}
        <SettingRow
          title={m.activity_accepting()}
          description={activity.status === "open"
            ? m.conversation_status_open()
            : m.conversation_status_closed()}
          icon="message"
          disabled={activity.busy}
          switchProps={{ class: "px-3 py-2 bg-sky-lightest" }}
          bind:checked={
            () => activity.status === "open",
            () => {
              close(activity.changeLifecycle);
            }
          }
        />
      {/if}
      {@render links()}
      <div class="border-t border-sky-lighter pt-1">
        <Button
          variant="quiet"
          size="control"
          class="w-full justify-start px-2 text-start whitespace-normal"
          href={`${settingsHref}#visibility`}
          aria-haspopup="dialog"
        >
          <span
            class="icon-[lucide--globe] size-5 shrink-0 text-ink-light"
            aria-hidden="true"
          ></span>
          {m.activity_visibility_settings()}
        </Button>
      </div>
    </div>
  {/snippet}
</ManagementSharePopover>
