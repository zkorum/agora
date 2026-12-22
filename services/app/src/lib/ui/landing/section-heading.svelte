<script lang="ts">
  import GradientText from "$ui/shared/gradient-text.svelte";
  import Text from "$ui/shared/text.svelte";

  let {
    label,
    angle,
    class: className,
  }: {
    label: string;
    angle?: number;
    class?: string;
  } = $props();
</script>

<Text element="h2" size="base" weight="bold" class={className}>
  <GradientText {angle}>{label}</GradientText>
</Text>
