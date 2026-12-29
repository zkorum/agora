<script lang="ts">
  import { getLocale } from "#lib/paraglide/runtime.js";
  import ComparisonArticle from "$components/landing/comparison-article.svelte";
  import { comparisonSlug } from "$components/landing/faq-comparison-content.js";
  import ConversationTypeGuide from "$components/shared/conversation-type-guide.svelte";
  import PrioritizationMethodPicker from "$components/shared/prioritization-method-picker.svelte";
  import { formatResourceDate } from "$logic/shared/resource-date.js";
  import GradientText from "$ui/shared/gradient-text.svelte";
  import Text from "$ui/shared/text.svelte";

  import type { PageData } from "./$types.js";

  let { data }: { data: PageData } = $props();
</script>

{#if data.post.slug === comparisonSlug}
  <ComparisonArticle />
{:else}
  {@const sections = data.post.content.split(
    /<!-- (conversation-type-guide|prioritization-method-picker) -->/,
  )}
  <article
    class="
      mx-auto max-w-3xl px-4 pb-20 wrap-anywhere
      sm:px-6
    "
  >
    <header class="mb-12">
      <Text size="title-md" weight="bold" element="h1" class="mb-4">
        <GradientText>{data.post.title}</GradientText>
      </Text>
      <Text
        size="sm"
        element="div"
        class="flex items-center gap-4 text-muted-foreground"
      >
        <span>{data.post.author}</span>
        <span
          >{formatResourceDate({
            date: data.post.date,
            locale: getLocale(),
          })}</span
        >
      </Text>
    </header>

    {#each sections as section, index (index)}
      {#if section === "conversation-type-guide"}
        <div class="my-6">
          <ConversationTypeGuide />
        </div>
      {:else if section === "prioritization-method-picker"}
        <PrioritizationMethodPicker />
      {:else}
        {@render articleContent(section)}
      {/if}
    {/each}
  </article>
{/if}

{#snippet articleContent(html: string)}
  <div class="prose prose-lg max-w-none font-sans">{@html html}</div>
{/snippet}
