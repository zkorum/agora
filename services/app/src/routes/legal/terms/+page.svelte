<script lang="ts">
  import LegalDocument from "$components/legal/legal-document.svelte";
  import TermsBody from "$components/legal/terms/terms-body.svelte";

  import type { PageProps } from "./$types.js";

  let { data }: PageProps = $props();
</script>

{#key data.locale}
  <LegalDocument
    id="terms-document"
    locale={data.locale}
    update={data.update}
    englishTitle={data.english.termsOfService}
    translatedTitle={data.selected.termsOfService}
    notice={{
      title: data.selected.automatedTranslationNoticeTitle,
      statement: data.selected.automatedTranslationNotice,
      viewTranslation: data.selected.viewTranslation,
      viewEnglish: data.selected.viewAuthoritativeEnglishVersion,
    }}
  >
    {#snippet children(english)}
      <TermsBody content={english ? data.english : data.selected} />
    {/snippet}
  </LegalDocument>
{/key}
