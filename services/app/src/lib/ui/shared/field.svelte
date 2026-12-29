<script lang="ts">
  import { Label } from "bits-ui";
  import type { Snippet } from "svelte";
  import type {
    HTMLInputAttributes,
    HTMLTextareaAttributes,
  } from "svelte/elements";

  import FieldLabel from "./field-label.svelte";

  let {
    label,
    hideLabel = false,
    labelSize,
    value = $bindable(""),
    placeholder = "",
    multiline = false,
    hint,
    footerAction,
    error,
    readonly = false,
    inputProps = {},
    textareaProps = {},
    labelRef = $bindable(null),
  }: {
    label: string;
    hideLabel?: boolean;
    labelSize?: "sm" | "base";
    value?: string;
    placeholder?: string;
    multiline?: boolean;
    hint?: string;
    footerAction?: Snippet;
    error?: string;
    readonly?: boolean;
    inputProps?: Omit<
      HTMLInputAttributes,
      "value" | "children" | "placeholder" | "readonly"
    >;
    textareaProps?: Omit<
      HTMLTextareaAttributes,
      "value" | "children" | "placeholder" | "readonly"
    >;
    labelRef?: Label.RootProps["ref"];
  } = $props();
  const id = $props.id();
  const hintId = `${id}-hint`;
  const controlProps = $derived(multiline ? textareaProps : inputProps);
  const controlId = $derived(controlProps.id ?? id);
  const invalid = $derived(error ? true : controlProps["aria-invalid"]);
  const describedBy = $derived(
    [controlProps["aria-describedby"], hint && hintId, error && `${id}-error`]
      .filter(Boolean)
      .join(" ") || undefined,
  );
  const controlClass =
    "w-full rounded-(--field-radius,8px) border border-sky-lighter bg-sky-white p-(--field-padding,12px_14px) text-ink-dark placeholder:text-sky-dark aria-invalid:border-red-darkest";
</script>

<div class="flex min-w-0 flex-col gap-2 text-base text-ink-base">
  <Label.Root
    for={controlId}
    bind:ref={labelRef}
    class={hideLabel ? "sr-only" : undefined}
  >
    <FieldLabel
      text={label}
      size={labelSize}
      required={controlProps.required === true}
    />
  </Label.Root>
  {#if multiline}<textarea
      {...textareaProps}
      id={controlId}
      class={[
        controlClass,
        "min-h-(--field-textarea-min-height,110px) resize-y",
        textareaProps.class,
      ]}
      bind:value
      {placeholder}
      {readonly}
      aria-invalid={invalid}
      aria-describedby={describedBy}
      rows={textareaProps.rows ?? 4}></textarea>{:else}<input
      {...inputProps}
      id={controlId}
      class={[controlClass, inputProps.class]}
      bind:value
      {placeholder}
      {readonly}
      aria-invalid={invalid}
      aria-describedby={describedBy}
    />{/if}
  {#if footerAction ?? hint}
    <div
      class={footerAction
        ? "flex flex-wrap items-center justify-between gap-x-3 gap-y-1"
        : "contents"}
    >
      {@render footerAction?.()}
      {#if hint}<small class="text-xs text-ink-light" id={hintId}>{hint}</small
        >{/if}
    </div>
  {/if}
  {#if error}<small class="text-sm text-red-darkest" id={`${id}-error`}
      >{error}</small
    >{/if}
</div>
