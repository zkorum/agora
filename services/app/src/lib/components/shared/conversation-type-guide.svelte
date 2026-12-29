<script lang="ts">
  import * as m from "#lib/paraglide/messages.js";
  import ConversationGuidanceBadge from "$ui/shared/conversation-guidance-badge.svelte";

  const conversations = [
    {
      kind: "prioritizing",
      heading: m.conversation_guide_prioritizing_heading,
      description: m.conversation_guide_prioritizing_description,
    },
    {
      kind: "polis",
      heading: m.conversation_guide_polis_heading,
      description: m.conversation_guide_polis_description,
    },
    {
      kind: "gathering",
      heading: m.conversation_guide_gathering_heading,
      description: m.conversation_guide_gathering_description,
    },
  ] as const;
</script>

<div class="@container grid min-w-0 gap-4 wrap-anywhere text-ink-base">
  <p class="text-base/relaxed">{m.conversation_guide_intro()}</p>
  <ul
    class="
      grid gap-3
      @2xl:grid-cols-3
    "
  >
    {#each conversations as conversation (conversation.kind)}
      <li
        class="
          flex min-w-0 flex-col gap-2 rounded-xl border border-sky-lighter
          bg-sky-white p-3
        "
      >
        <ConversationGuidanceBadge kind={conversation.kind} />
        <h3 class="text-base/tight-lg font-semibold text-ink-darker">
          {conversation.heading()}
        </h3>
        <p class="text-sm/tight-lg text-ink-light">
          {conversation.description()}
        </p>
      </li>
    {/each}
  </ul>
  <p class="text-base/relaxed">{m.conversation_guide_closing()}</p>
</div>
