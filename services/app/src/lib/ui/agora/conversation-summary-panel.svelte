<script lang="ts">
  import type { Snippet } from "svelte";
  import type { Attachment } from "svelte/attachments";

  import * as m from "#lib/paraglide/messages.js";
  import type { PrioritizationMethod } from "$logic/agora/prioritization-method.js";
  import Chip from "$ui/shared/chip.svelte";
  import type { ConversationViewKind } from "$ui/shared/conversation-kinds.js";
  import EditableSummaryField from "$ui/shared/editable-summary-field.svelte";
  import Panel from "$ui/shared/panel.svelte";

  import ConversationBadge from "./conversation-badge.svelte";
  import type { ConversationViewStatus } from "./view-types.js";

  let {
    kind,
    method,
    title,
    titleRegionAttachment,
    description,
    status,
    dirty = false,
    oneditname,
    oneditdescription,
    nextActivity,
  }: {
    kind: ConversationViewKind;
    method?: PrioritizationMethod;
    title: string;
    titleRegionAttachment?: Attachment<HTMLDivElement>;
    description: string;
    status?: ConversationViewStatus;
    dirty?: boolean;
    oneditname?: (event: MouseEvent) => void;
    oneditdescription?: (event: MouseEvent) => void;
    nextActivity?: Snippet;
  } = $props();
</script>

<Panel appearance="activity">
  <div class="flex flex-wrap items-center justify-between gap-2">
    <ConversationBadge {kind} {method} variant="guidance" />
    <div class="flex flex-wrap items-center gap-2">
      {#if status}<ConversationBadge {status} />{/if}
      {#if dirty}
        <Chip variant="tinted">
          <span class="icon-[lucide--pencil] size-3 shrink-0" aria-hidden="true"
          ></span>
          {m.conversation_edit_unpublished()}
        </Chip>
      {/if}
    </div>
  </div>
  <div class="mt-4 grid min-w-0 justify-items-start gap-1">
    <EditableSummaryField
      variant="title"
      {titleRegionAttachment}
      label={m.conversation_settings_edit_name()}
      onedit={oneditname}>{title}</EditableSummaryField
    >
    <EditableSummaryField
      variant={description || !oneditdescription ? "description" : "add"}
      label={description
        ? m.conversation_settings_edit_description()
        : m.conversation_settings_add_description()}
      onedit={oneditdescription}
      ><span class="whitespace-pre-wrap"
        >{description || m.authoring_no_description()}</span
      ></EditableSummaryField
    >
  </div>
  {@render nextActivity?.()}
</Panel>
