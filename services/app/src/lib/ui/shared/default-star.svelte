<script lang="ts">
  let { active, label }: { active: boolean; label?: string } = $props();
</script>

<span
  role={label ? "img" : undefined}
  aria-label={label}
  aria-hidden={label ? undefined : true}
  title={label}
  class={[
    "size-4 shrink-0",
    active
      ? "icon-[mdi--star] text-primary-dark"
      : "icon-[lucide--star] text-ink-light",
  ]}
></span>
