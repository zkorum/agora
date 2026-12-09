<script lang="ts">
  import LanguageSelect from "$ui/shared/language-select.svelte";
  import type { LanguageSelectVariant } from "$ui/shared/view-types.js";

  import {
    changeDisplayLocale,
    getDisplayLocale,
  } from "./display-language-navigation.js";

  let { variant }: { variant?: LanguageSelectVariant } = $props();
</script>

<LanguageSelect
  value={getDisplayLocale()}
  {variant}
  onchange={changeDisplayLocale}
/>
