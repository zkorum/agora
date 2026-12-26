<script lang="ts">
  import LegalIndex from "$components/legal/legal-index.svelte";

  import type { PageProps } from "./$types.js";

  let { data }: PageProps = $props();
</script>

<LegalIndex content={data.content} />
