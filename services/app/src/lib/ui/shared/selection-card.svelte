<script lang="ts" generics="Value extends string">
  import { Label } from "bits-ui";
  import type { Snippet } from "svelte";

  import Button from "./button.svelte";
  import Spinner from "./spinner.svelte";
  const base =
    "flex min-w-0 flex-col rounded-xl border text-start text-ink-light motion-safe:transition-colors";
  const interactive =
    "cursor-pointer focus-visible:outline-2 focus-visible:outline-primary-dark has-focus-visible:outline-2 has-focus-visible:outline-primary-dark";
  type Props = {
    compact?: boolean;
    disabled?: boolean;
    illustration?: Snippet;
    heading: Snippet;
    children?: Snippet;
  } & (
    | {
        mode: "radio";
        name: string;
        value: Value;
        checked: boolean;
        required?: boolean;
        describedBy?: string;
        onselect: (value: Value) => void;
      }
    | {
        mode: "action";
        current?: boolean;
        loading?: boolean;
        onclick: () => void;
      }
  );
  let props: Props = $props();
  const contentSpacing = $derived(
    props.compact
      ? "gap-1 px-4 py-3 text-sm"
      : props.illustration
        ? "gap-2 p-3.5 text-sm md:p-4"
        : "gap-4 p-6 text-base max-md:gap-2 max-md:p-3.5 max-md:text-sm",
  );
  const spacing = $derived(
    props.illustration
      ? "group/card isolate overflow-hidden -outline-offset-4"
      : `focus-visible:-outline-offset-4 has-focus-visible:-outline-offset-4 ${contentSpacing}`,
  );
  const id = $props.id();
  const headingId = `${id}-heading`;
  const descriptionId = `${id}-description`;
</script>

{#snippet body(control?: Snippet)}
  {#if props.illustration}
    <span class="relative -z-10">
      {@render props.illustration()}
      {#if control}
        <span class="absolute inset-e-3 top-3 flex">{@render control()}</span>
      {/if}
    </span>
    <span class={["flex flex-col", contentSpacing]}>
      {@render content()}
    </span>
  {:else}
    {@render content(control)}
  {/if}
{/snippet}

{#snippet content(control?: Snippet)}
  <span class="flex items-center gap-2">
    <span
      class={[
        "min-w-0 wrap-anywhere",
        props.mode === "action" && props.current !== undefined && "grow",
      ]}
      id={headingId}>{@render props.heading()}</span
    >
    {#if props.mode === "action" && props.loading}<Spinner />{/if}
    {@render control?.()}
  </span>
  {#if props.children}<span id={descriptionId}>{@render props.children()}</span
    >{/if}
{/snippet}
{#if props.mode === "radio"}
  {#snippet radio()}<input
      class="ms-auto size-4.5 flex-none cursor-[inherit] accent-primary-base"
      type="radio"
      {id}
      name={props.name}
      value={props.value}
      checked={props.checked}
      disabled={props.disabled}
      required={props.required}
      aria-labelledby={headingId}
      aria-describedby={[props.children && descriptionId, props.describedBy]
        .filter(Boolean)
        .join(" ") || undefined}
      onclick={(event) => {
        if (
          props.mode !== "radio" ||
          props.checked === event.currentTarget.checked
        )
          return;
        props.onselect(props.value);
        // A controlled selection may reject the change. Cancelling activation
        // restores the entire radio group, including its previously checked item.
        if (!props.checked) event.preventDefault();
      }}
    />{/snippet}
  <Label.Root
    for={id}
    data-selection-card
    class={[
      base,
      spacing,
      interactive,
      `
        border-sky-lighter bg-sky-white
        has-checked:border-primary-base has-checked:bg-primary-lightest
        has-disabled:cursor-(--choice-card-disabled-cursor,not-allowed)
        has-disabled:opacity-70
        has-[:enabled:not(:checked)]:hover:border-sky-dark
        has-[:enabled:not(:checked)]:hover:bg-sky-off-white
      `,
    ]}
  >
    {@render body(radio)}
  </Label.Root>
{:else}<Button
    variant="unstyled"
    class={[
      base,
      spacing,
      interactive,
      props.current
        ? "border-primary-base bg-primary-lightest"
        : "border-sky-lighter bg-sky-white enabled:hover:border-sky-dark enabled:hover:bg-sky-off-white",
      props.loading ? "disabled:cursor-wait" : "disabled:cursor-not-allowed",
      "disabled:opacity-70",
    ].join(" ")}
    data-selection-card
    type="button"
    aria-current={props.current ? "true" : undefined}
    aria-labelledby={headingId}
    aria-describedby={props.children ? descriptionId : undefined}
    loading={props.loading}
    disabled={props.disabled}
    onclick={props.onclick}>{@render body()}</Button
  >{/if}
