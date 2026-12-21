<script lang="ts">
  let {
    id,
    title,
    description,
  }: { id: string; title: string; description: string } = $props();
</script>

<div
  class="
    mb-1 grid gap-1 border-b border-sky-lighter px-2.5 pt-2 pb-3.5 wrap-anywhere
  "
>
  <h2 id={`${id}-heading`} tabindex="-1" class="font-semibold">
    {title}
  </h2>
  <p id={`${id}-description`} class="text-sm">{description}</p>
</div>
