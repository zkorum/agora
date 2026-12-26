<script lang="ts">
  import { getLocale } from "#lib/paraglide/runtime.js";
  import PrioritizationMethodPicker from "$components/landing/prioritization-method-picker.svelte";
  import { formatResourceDate } from "$logic/shared/resource-date.js";
  import GradientText from "$ui/shared/gradient-text.svelte";
  import Text from "$ui/shared/text.svelte";

  import type { PageData } from "./$types.js";

  let { data }: { data: PageData } = $props();
  const sections = $derived(
    data.post.content.split("<!-- prioritization-method-picker -->"),
  );
</script>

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

  {@render articleContent(sections[0])}
  {#if sections.length > 1}
    <PrioritizationMethodPicker />
    {@render articleContent(sections[1])}
  {/if}
</article>

{#snippet articleContent(html: string)}
  <div class="prose prose-lg max-w-none font-sans">{@html html}</div>
{/snippet}
