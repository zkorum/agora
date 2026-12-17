<script lang="ts">
  let {
    label,
    value,
    max,
    valueText,
    compact = false,
  }: {
    label: string;
    value: number;
    max: number;
    valueText?: string;
    compact?: boolean;
  } = $props();
</script>

<progress
  {max}
  {value}
  aria-label={label}
  aria-valuetext={valueText}
  class={[
    compact ? "h-1" : "h-1.5",
    `
      block w-full min-w-0 flex-1 appearance-none overflow-hidden rounded-full
      border-0 bg-sky-lighter
      forced-colors:border forced-colors:border-[CanvasText]
      forced-colors:bg-[Canvas] forced-colors:forced-color-adjust-none
      [&::-moz-progress-bar]:rounded-full
      not-forced-colors:[&::-moz-progress-bar]:gradient-primary
      forced-colors:[&::-moz-progress-bar]:bg-[CanvasText]
      [&::-webkit-progress-bar]:bg-sky-lighter
      forced-colors:[&::-webkit-progress-bar]:bg-[Canvas]
      [&::-webkit-progress-value]:rounded-full
      not-forced-colors:[&::-webkit-progress-value]:gradient-primary
      forced-colors:[&::-webkit-progress-value]:bg-[CanvasText]
    `,
  ]}
></progress>
