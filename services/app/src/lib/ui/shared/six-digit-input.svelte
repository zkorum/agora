<script lang="ts">
  import { Label, PinInput } from "bits-ui";

  import FieldLabel from "./field-label.svelte";

  const uid = $props.id();
  let {
    inputId = `${uid}-input`,
    label,
    hint,
    value = $bindable(""),
    ref = $bindable(null),
    inputRef = $bindable(null),
    ...props
  }: Omit<
    PinInput.RootProps,
    | "children"
    | "maxlength"
    | "minlength"
    | "pattern"
    | "type"
    | "inputmode"
    | "dir"
  > & { label: string; hint?: string } = $props();
  const hintId = `${uid}-hint`;
</script>

<div class="flex min-w-0 flex-col gap-2 text-base text-ink-base">
  <Label.Root for={inputId}>
    <FieldLabel text={label} required={props.required === true} />
  </Label.Root>
  <!-- Clip Bits UI's extra password-manager space on the right, even in RTL. -->
  <div dir="ltr">
    <PinInput.Root
      {...props}
      {inputId}
      bind:ref
      bind:inputRef
      bind:value
      type="text"
      inputmode="numeric"
      minlength={6}
      maxlength={6}
      pattern="^[0-9]+$"
      dir="ltr"
      aria-describedby={[props["aria-describedby"], hint && hintId]
        .filter(Boolean)
        .join(" ") || undefined}
      class={["w-full overflow-hidden", props.class]}
    >
      {#snippet children({ cells })}
        <div aria-hidden="true" class="grid grid-cols-6 gap-2">
          {#each cells as cell, position (position)}
            <PinInput.Cell
              {cell}
              class="
                grid h-12 min-w-0 place-items-center rounded-lg border
                border-sky-dark bg-sky-white text-center text-2xl font-medium
                text-ink-dark tabular-nums
                data-active:outline-2 data-active:-outline-offset-2
                data-active:outline-primary-base
              "
            >
              {cell.char ?? ""}
            </PinInput.Cell>
          {/each}
        </div>
      {/snippet}
    </PinInput.Root>
  </div>
  {#if hint}<small class="text-xs text-ink-light" id={hintId}>{hint}</small
    >{/if}
</div>
