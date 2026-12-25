<script lang="ts">
  import * as m from "#lib/paraglide/messages.js";
  import ConversationBadge from "$ui/agora/conversation-badge.svelte";
  import SettingRow from "$ui/shared/setting-row.svelte";

  import type { createCloseActivitySelection } from "./close-activity-selection.svelte.js";

  let {
    sources,
    selection,
    disabled = false,
  }: {
    sources: readonly {
      id: string;
      title: string;
      conversationType: "gathering" | "polis";
    }[];
    selection: ReturnType<typeof createCloseActivitySelection>;
    disabled?: boolean;
  } = $props();
</script>

{#each sources as source (source.id)}
  <fieldset class="min-w-0">
    <legend
      class="mb-2 flex items-center gap-1.5 text-sm font-medium text-ink-light"
    >
      <span class="icon-[lucide--link-2] size-4 shrink-0" aria-hidden="true"
      ></span>
      {m.linked_picker_title()}
    </legend>
    <SettingRow
      title={m.linked_create_close_source({ title: source.title })}
      description={m.project_conversation_close_description()}
      {disabled}
      bind:checked={
        () => selection.includes(source.id),
        (checked: boolean) => {
          selection.set({ id: source.id, checked });
        }
      }
    >
      {#snippet icon()}
        <ConversationBadge kind={source.conversationType} variant="icon" />
      {/snippet}
    </SettingRow>
  </fieldset>
{/each}
