<script lang="ts">
  import {
    conversationKinds,
    type ConversationViewKind,
  } from "./conversation-kinds.js";
  import Icon from "./icon.svelte";
  import type { IconName } from "./view-types.js";

  let {
    kind,
    icon,
    iconLabel,
  }: {
    kind: ConversationViewKind;
    icon?: IconName;
    iconLabel?: string;
  } = $props();
</script>

<span
  class="
    inline-flex w-fit max-w-full items-center rounded-lg bg-sky-lightest p-0.5
    text-sm leading-none font-medium whitespace-normal text-ink-base
  "
>
  <span
    class={[
      "inline-flex shrink-0 rounded-md p-1.5 text-sky-white",
      conversationKinds[kind].tileColor,
    ]}
  >
    <Icon name={icon ?? kind} size={14} label={iconLabel} />
  </span>
  <span class="min-w-0 p-1.5 wrap-anywhere"
    >{conversationKinds[kind].label()}</span
  >
</span>
