<script lang="ts">
  import PrioritizingMethodPicker from "$components/landing/prioritizing-method-picker.svelte";
  import { getLocale } from "#lib/paraglide/runtime.js";
  import { formatResourceDate } from "$logic/shared/resource-date.js";
  import GradientText from "$ui/shared/gradient-text.svelte";
  import Text from "$ui/shared/text.svelte";

  import type { PageData } from "./$types.js";

  let { data }: { data: PageData } = $props();
  const [body, afterPicker] = $derived(
    data.post.content.split("<!-- prioritizing-method-picker -->"),
  );
</script>

<article class="mx-auto max-w-3xl px-6 pb-20">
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

  <div class="prose prose-lg max-w-none font-sans">
    <!-- Repository-owned Markdown is rendered on the server, including authored HTML. -->
    {@html body}
    {#if afterPicker !== undefined}
      <div class="not-prose"><PrioritizingMethodPicker /></div>
      {@html afterPicker}
    {/if}

  </div>
</article>
