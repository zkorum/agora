<script lang="ts">
  let { size = 16 }: { size?: number } = $props();
</script>

<span
  class="
    inline-block size-(--size) shrink-0 rounded-full border-2 border-current
    border-e-transparent
    motion-safe:animate-spin motion-safe:[animation-duration:0.75s]
  "
  aria-hidden="true"
  style:--size={`${size}px`}
></span>
