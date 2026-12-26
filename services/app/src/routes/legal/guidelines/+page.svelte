<script lang="ts">
  import GuidelinesBody from "$components/legal/guidelines/guidelines-body.svelte";
  import LegalDocument from "$components/legal/legal-document.svelte";

  import type { PageProps } from "./$types.js";

  let { data }: PageProps = $props();
  const notice = $derived(data.selected.automatedTranslationNotice);
</script>

{#key data.locale}
  <LegalDocument
    id="community-guidelines-content"
    locale={data.locale}
    englishTitle={data.english.title}
    translatedTitle={data.selected.title}
    notice={{
      title: notice.title,
      statement: notice.message,
      viewTranslation: notice.returnTranslated,
      viewEnglish: notice.viewEnglish,
    }}
  >
    {#snippet children(english)}
      <GuidelinesBody content={english ? data.english : data.selected} />
    {/snippet}
  </LegalDocument>
{/key}
