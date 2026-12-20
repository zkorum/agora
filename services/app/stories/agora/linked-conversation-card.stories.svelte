<script module lang="ts">
  import { defineMeta } from "@storybook/addon-svelte-csf";
  import type { ComponentProps } from "svelte";

  import LinkedConversationCard from "$ui/agora/linked-conversation-card.svelte";

  const { Story } = defineMeta({
    title: "Agora/Linked conversation card",
    component: LinkedConversationCard,
  });
</script>

<Story
  name="Navigable title"
  args={{ kind: "gathering", title: "Ideas for our park", href: "#park" }}
/>
<Story
  name="Long title in a narrow container"
  args={{
    kind: "polis",
    title:
      "How can we make the routes to our neighbourhood parks safer for everyone?",
    href: "#routes",
  }}
>
  {#snippet template(args: ComponentProps<typeof LinkedConversationCard>)}
    <div class="w-64 max-w-full">
      <LinkedConversationCard {...args} />
    </div>
  {/snippet}
</Story>
<Story
  name="Static title"
  args={{ kind: "polis", title: "Safer routes to school" }}
/>
<Story name="Icon and label only" args={{ kind: "gathering" }} />
