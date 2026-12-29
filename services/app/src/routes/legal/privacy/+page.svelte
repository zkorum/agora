<script lang="ts">
  import LegalDocument from "$components/legal/legal-document.svelte";
  import PrivacyBody from "$components/legal/privacy/privacy-body.svelte";

  import type { PageProps } from "./$types.js";

  let { data }: PageProps = $props();
</script>

{#key data.locale}
  <LegalDocument
    id="privacy-policy-content"
    locale={data.locale}
    update={data.update}
    englishTitle={data.english.title}
    translatedTitle={data.selected.title}
    notice={data.selected.automatedTranslationNotice}
  >
    {#snippet children(english)}
      <PrivacyBody nodes={english ? data.english.nodes : data.selected.nodes} />
    {/snippet}
  </LegalDocument>
{/key}
