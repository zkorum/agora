<script lang="ts">
  import { Checkbox, Label } from "bits-ui";
  import type { Snippet } from "svelte";

  import FieldLabel from "./field-label.svelte";

  let {
    label,
    labelDir,
    leading,
    checked = $bindable(false),
    ...props
  }: Omit<Checkbox.RootProps, "children" | "child" | "checked"> & {
    label: string;
    labelDir?: "ltr" | "rtl" | "auto";
    leading?: Snippet;
    checked?: boolean;
  } = $props();
  const uid = $props.id();
</script>

<div class="flex min-h-11.5 items-center gap-2">
  <Checkbox.Root
    {...props}
    id={props.id ?? uid}
    bind:checked
    class={[
      `
        peer grid size-5 shrink-0 place-items-center rounded-sm border
        border-sky-base bg-sky-white
        focus-visible:outline-primary-base
        disabled:opacity-60
        aria-checked:border-primary-base aria-checked:bg-primary-base
      `,
      props.class,
    ]}
  >
    {#if checked}<span
        class="icon-[lucide--check] size-4 text-sky-white"
        aria-hidden="true"
      ></span>{/if}
  </Checkbox.Root>
  <Label.Root
    for={props.id ?? uid}
    class="
      flex min-w-0 flex-1 items-center gap-2 self-stretch
      peer-disabled:opacity-60
    "
  >
    {@render leading?.()}
    <span dir={labelDir}>
      {#if props.required}
        <FieldLabel text={label} size="base" required />
      {:else}
        {label}
      {/if}
    </span>
  </Label.Root>
</div>
