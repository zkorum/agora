<script lang="ts">
  let { class: className = "" }: { class?: string } = $props();
</script>

<div
  aria-hidden="true"
  class={[
    `
      animate-pulse bg-sky-lighter [animation-duration:3s]
      [animation-timing-function:ease-in-out]
      motion-reduce:animate-none
      [:where(&)]:h-4 [:where(&)]:rounded-lg
    `,
    className,
  ]}
></div>
