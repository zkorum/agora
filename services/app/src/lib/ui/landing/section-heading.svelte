<script lang="ts">
  import GradientText from "$ui/shared/gradient-text.svelte";
  import Text from "$ui/shared/text.svelte";

  let {
    label,
    id,
    intro,
  }: {
    label: string;
    id?: string;
    intro?: string;
  } = $props();
</script>

<div class="mb-8 text-center wrap-anywhere">
  <h2 {id} class="text-title-sm font-bold tracking-ui text-balance">
    <GradientText>{label}</GradientText>
  </h2>
  {#if intro}
    <Text
      size="lg"
      class="
        mx-auto mt-2 max-w-165 text-start text-pretty text-secondary-foreground
      "
    >
      {intro}
    </Text>
  {/if}
</div>
