<script lang="ts">
  import GradientText from "$ui/shared/gradient-text.svelte";

  let { title }: { title: string } = $props();
</script>

<h1
  class="
    text-[clamp(1.625rem,8vw,3rem)] leading-tight font-bold tracking-ui
    text-balance wrap-anywhere
  "
>
  <GradientText class="max-w-full">{title}</GradientText>
</h1>
