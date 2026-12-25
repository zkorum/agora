<script lang="ts">
  import { useCases } from "$components/landing/use-case-content";
  import UseCasePage from "$components/landing/use-case-page.svelte";

  import type { PageProps } from "./$types.js";

  let { data }: PageProps = $props();
  const useCase = $derived(useCases.find(({ slug }) => slug === data.slug));
</script>

{#if useCase}
  <UseCasePage {useCase} />
{/if}
