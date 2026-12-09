<script lang="ts">
  let {
    text,
    id,
    required = false,
    size = "sm",
  }: {
    text: string;
    id?: string;
    required?: boolean;
    size?: "sm" | "base";
  } = $props();
</script>

<span
  {id}
  class={[
    "font-medium text-ink-base",
    size === "base" ? "text-base" : "text-sm",
  ]}
  >{text}{#if required}<span
      class="
        ms-[0.25em] text-red-darkest
        after:content-['*']
      "
      aria-hidden="true"
    ></span>{/if}</span
>
