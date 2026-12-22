<script lang="ts">
  import * as m from "#lib/paraglide/messages.js";
  import ConversationActionMenu from "$ui/agora/conversation-action-menu.svelte";
  import type { CloseActionMenu } from "$ui/agora/view-types.js";
  import Button from "$ui/shared/button.svelte";

  let {
    name,
    disabled,
    onremoveall,
    onchangeSelection,
  }: {
    name: string;
    disabled: boolean;
    onremoveall: () => void;
    onchangeSelection?: () => void;
  } = $props();
</script>

<ConversationActionMenu label={m.org_actions({ name })} {disabled}>
  {#snippet trigger()}
    <span class="mx-3 icon-[lucide--ellipsis] size-5" aria-hidden="true"></span>
  {/snippet}
  {#snippet children(_: boolean, close: CloseActionMenu)}
    <div class="grid gap-1">
      {#if onchangeSelection}
        <Button
          variant="quiet"
          class="justify-start"
          {disabled}
          onclick={() => {
            close(onchangeSelection);
          }}
        >
          <span class="icon-[lucide--list-checks] size-4" aria-hidden="true"
          ></span>
          {m.linked_picker_change()}
        </Button>
      {/if}
      <Button
        variant="quiet"
        class="justify-start text-red-darkest"
        {disabled}
        onclick={() => {
          close(onremoveall);
        }}
      >
        <span class="icon-[lucide--trash-2] size-4" aria-hidden="true"></span>
        {m.statement_remove_all()}
      </Button>
    </div>
  {/snippet}
</ConversationActionMenu>
