<script lang="ts">
  import { tick } from "svelte";

  import * as m from "#lib/paraglide/messages.js";
  import { formatExactAmount } from "$logic/shared/format-amount.js";
  import ConversationBadge from "$ui/agora/conversation-badge.svelte";
  import Button from "$ui/shared/button.svelte";
  import NumberField from "$ui/shared/number-field.svelte";

  import type {
    ConversationOrderRow,
    OrderHint,
  } from "./project-conversation-order-presentation.js";

  let {
    row,
    count,
    disabled,
    savedPosition,
    dropState,
    onmove,
  }: {
    row: ConversationOrderRow;
    count: number;
    disabled: boolean;
    savedPosition: number | undefined;
    dropState: "normal" | "possible" | "target";
    onmove: (input: { id: string; index: number }) => boolean;
  } = $props();
  const title = $derived(
    row.source.title.trim() || m.project_workspace_activity_untitled(),
  );
  const controlTitle = $derived(
    row.source.draft
      ? `${title} · ${m.project_workspace_activity_draft()}`
      : title,
  );
  // A refresh can replace the row mid-edit without changing its position.
  const stagedPosition = $derived(row.index + 1);
  let position = $derived<number | undefined>(stagedPosition);
  const fieldId = $props.id();
  const hintId = $derived(
    row.after || row.before ? `${fieldId}-links` : undefined,
  );

  // Moving a keyed node can blur its active element in some browsers.
  async function moveWithKeys(event: KeyboardEvent) {
    if (event.key !== "ArrowUp" && event.key !== "ArrowDown") return;
    event.preventDefault();
    const grip = event.currentTarget;
    if (
      !onmove({
        id: row.source.id,
        index: row.index + (event.key === "ArrowUp" ? -1 : 1),
      })
    )
      return;
    await tick();
    if (grip instanceof HTMLElement) grip.focus();
  }

  async function commitPosition(input: HTMLInputElement) {
    const wasFocused = document.activeElement === input;
    const value = input.valueAsNumber;
    const accepted =
      Number.isInteger(value) &&
      onmove({ id: row.source.id, index: value - 1 });
    position = accepted ? value : stagedPosition;
    input.value = String(position);
    await tick();
    // Native stepper changes also reorder the keyed row. Repair lost focus
    // without stealing it from the next control when Tab committed the edit.
    if (wasFocused && document.activeElement === document.body) input.focus();
  }

  function enterPosition(event: KeyboardEvent) {
    const field = event.currentTarget;
    if (event.key !== "Enter" || !(field instanceof HTMLInputElement)) return;
    event.preventDefault();
    void commitPosition(field);
  }
</script>

{#snippet hint(value: OrderHint)}
  <span aria-hidden="true" title={value.description}>{value.label}</span>
  <span class="sr-only">{value.description}</span>
{/snippet}

<li
  data-order-row={row.source.id}
  draggable={!disabled}
  class={[
    "flex min-w-0 items-center gap-2 rounded-xl border p-2.5",
    !disabled && "cursor-grab",
    dropState === "target" &&
      "border-primary-base bg-primary-lightest ring-2 ring-primary-base",
    dropState === "possible" &&
      "border-dashed border-primary-base bg-primary-lightest",
    dropState === "normal" && "border-sky-lighter bg-sky-white",
  ]}
>
  <Button
    variant="unstyled"
    {disabled}
    class="
      grid size-10 shrink-0 cursor-grab place-items-center rounded-lg
      text-ink-light
      focus-visible:outline-2 focus-visible:outline-primary-base
      active:cursor-grabbing
    "
    aria-label={m.project_order_move({ title: controlTitle })}
    aria-describedby={hintId}
    aria-keyshortcuts="ArrowUp ArrowDown"
    onkeydown={moveWithKeys}
    onclick={() => {
      const field = document.getElementById(fieldId);
      if (field instanceof HTMLInputElement) {
        field.focus();
        field.select();
      }
    }}
    ><span aria-hidden="true" class="icon-[lucide--grip-vertical] size-5"
    ></span></Button
  >
  <div class="grid min-w-0 flex-1 gap-1 select-none">
    <div class="flex flex-wrap gap-1">
      <ConversationBadge
        kind={row.source.conversationType}
        method={row.source.prioritizationMethod}
      />
      {#if row.source.draft}<ConversationBadge status="draft" />{/if}
    </div>
    <strong dir="auto" class="min-w-0 wrap-anywhere">{title}</strong>
    {#if savedPosition !== undefined}
      <span class="text-xs text-ink-light">
        {m.project_order_saved_position({
          position: formatExactAmount(savedPosition),
        })}
      </span>
    {/if}
    {#if hintId}
      <div
        id={hintId}
        class="flex min-w-0 items-baseline gap-1.5 text-xs text-ink-light"
      >
        <span
          aria-hidden="true"
          class="icon-[lucide--link-2] size-3.5 shrink-0 self-start"
        ></span>
        <div class="flex min-w-0 flex-wrap gap-x-2 gap-y-0.5 wrap-anywhere">
          {#if row.after}{@render hint(row.after)}{/if}
          {#if row.before}{@render hint(row.before)}{/if}
        </div>
      </div>
    {/if}
  </div>
  <div
    data-order-position
    class="
      w-16 shrink-0 cursor-auto
      [&_label]:sr-only
    "
  >
    <NumberField
      id={fieldId}
      label={m.project_order_position({ title: controlTitle })}
      aria-describedby={hintId}
      {disabled}
      min={1}
      max={count}
      step={1}
      class="w-full p-2 text-center"
      bind:value={position}
      onchange={(event: Event) => {
        if (event.currentTarget instanceof HTMLInputElement)
          void commitPosition(event.currentTarget);
      }}
      onkeydown={enterPosition}
    />
  </div>
</li>
