<script lang="ts">
  import { iconClasses, type IconName } from "./view-types.js";

  let {
    name,
    size = 18,
    label,
  }: { name: IconName; size?: number; label?: string } = $props();
</script>

<span
  class={[
    iconClasses[name],
    "inline-block size-(--icon-size) shrink-0 align-middle",
    {
      "rtl:-scale-x-100":
        name === "back" ||
        name === "forward" ||
        name === "chevronForward" ||
        name === "panel",
    },
  ]}
  style:--icon-size={`${size / 16}rem`}
  role={label ? "img" : undefined}
  aria-label={label}
  aria-hidden={label ? undefined : true}
  title={label}
></span>
