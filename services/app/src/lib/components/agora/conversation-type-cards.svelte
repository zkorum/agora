<script lang="ts">
  import { type DraftType, draftTypes } from "#lib/api/agora/projects.js";
  import * as m from "#lib/paraglide/messages.js";
  import ConversationBadge from "$ui/agora/conversation-badge.svelte";
  import ConversationIllustration from "$ui/agora/conversation-illustration.svelte";
  import { conversationKinds } from "$ui/shared/conversation-kinds.js";
  import SelectionCard from "$ui/shared/selection-card.svelte";

  type Props = {
    onselect: (type: DraftType) => void;
  } & (
    | {
        mode: "action";
        creating: DraftType | undefined;
        disabled: (type: DraftType) => boolean;
      }
    | {
        mode: "radio";
        selected: DraftType | undefined;
        allows: (type: DraftType) => boolean;
      }
  );
  let props: Props = $props();
</script>

<div
  class={[
    "grid",
    props.mode === "action"
      ? "grid-cols-[repeat(auto-fit,minmax(min(166px,100%),1fr))] gap-3"
      : `
        grid-cols-3 gap-3.5
        max-md:grid-cols-1
      `,
  ]}
>
  {#each draftTypes as type (type)}
    {@const incompatible = props.mode === "radio" && !props.allows(type)}
    <SelectionCard
      {...props.mode === "action"
        ? {
            mode: props.mode,
            loading: props.creating === type,
            disabled: props.disabled(type),
            onclick: () => {
              props.onselect(type);
            },
          }
        : {
            mode: props.mode,
            name: "conversationType",
            value: type,
            checked: props.selected === type,
            disabled: incompatible,
            onselect: props.onselect,
          }}
    >
      {#snippet illustration()}
        <ConversationIllustration kind={type} />
      {/snippet}
      {#snippet heading()}<ConversationBadge kind={type} />{/snippet}
      {incompatible
        ? m.linked_conversation_project_incompatible()
        : conversationKinds[type].shortDescription()}
    </SelectionCard>
  {/each}
</div>
