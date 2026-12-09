<script lang="ts">
  import * as m from "#lib/paraglide/messages.js";
  import type { LinkedConversationSource } from "$logic/agora/linked-conversation.js";
  import SettingRow from "$ui/shared/setting-row.svelte";

  import type { createCloseActivitySelection } from "./close-activity-selection.svelte.js";

  let {
    sources,
    selection,
    disabled = false,
  }: {
    sources: readonly Pick<LinkedConversationSource, "id" | "title">[];
    selection: ReturnType<typeof createCloseActivitySelection>;
    disabled?: boolean;
  } = $props();
</script>

{#each sources as source (source.id)}
  <SettingRow
    title={m.linked_create_close_source({ title: source.title })}
    icon="settings"
    {disabled}
    bind:checked={
      () => selection.includes(source.id),
      (checked: boolean) => {
        selection.set({ id: source.id, checked });
      }
    }
  />
{/each}
