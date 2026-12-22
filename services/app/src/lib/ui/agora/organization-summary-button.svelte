<script lang="ts">
  import type { Snippet } from "svelte";

  import * as m from "#lib/paraglide/messages.js";
  import {
    formatAmount,
    formatExactAmount,
  } from "$logic/shared/format-amount.js";
  import Button from "$ui/shared/button.svelte";

  let {
    name,
    additionalCount,
    label,
    action,
    ref = $bindable(null),
    children,
  }: {
    name: string | undefined;
    additionalCount: number;
    label: string;
    action:
      | { expanded: boolean; open: () => void }
      | { id: string; disabled: boolean; open: () => void };
    ref?: HTMLElement | null;
    children: Snippet;
  } = $props();

  const summaryId = $props.id();
  const edit = $derived("id" in action ? action : undefined);
  const count = $derived(
    edit ? formatExactAmount(additionalCount) : formatAmount(additionalCount),
  );
  const title = $derived.by(() => {
    if (edit || name === undefined) return undefined;
    return additionalCount
      ? m.project_workspace_organizations_summary({ name, count })
      : name;
  });
</script>

<Button
  variant="unstyled"
  class="
    relative z-1 inline-flex min-h-11 w-fit max-w-full min-w-0 cursor-pointer
    items-center justify-start gap-2 justify-self-start rounded-xl border
    border-sky-lighter bg-sky-off-white p-1.5 pe-3 text-start text-sm
    font-medium tracking-ui whitespace-normal text-ink-light transition-colors
    hover:bg-sky-lightest
    focus-visible:outline-2 focus-visible:outline-offset-2
    focus-visible:outline-primary-base
    disabled:pointer-events-none disabled:opacity-60
    motion-reduce:transition-none
    @sm/credits:gap-2.5 @sm/credits:p-2 @sm/credits:pe-3.5
  "
  id={edit?.id}
  data-project-credits={edit ? true : undefined}
  disabled={edit?.disabled}
  trailingIcon={edit ? "icon-[lucide--pencil] size-4 shrink-0" : undefined}
  aria-haspopup="dialog"
  aria-expanded={"expanded" in action ? action.expanded : undefined}
  aria-label={title ? `${label}: ${title}` : label}
  aria-describedby={edit && name !== undefined ? summaryId : undefined}
  {title}
  bind:ref
  onclick={action.open}
>
  {#if name !== undefined}
    <span class="flex min-w-0 flex-wrap items-center gap-x-[inherit] gap-y-1">
      <span
        class="
          isolate flex min-w-0 flex-wrap
          *:not-first:-ms-0.25
          *:first:z-2
          *:not-first:has-[img]:-ms-1
          *:nth-2:z-1
        "
      >
        {@render children()}
      </span>
      <span
        id={edit ? summaryId : undefined}
        class="flex max-w-max min-w-0 grow basis-[6ch] items-center gap-1"
        aria-hidden={edit ? undefined : true}
      >
        <bdi class="line-clamp-2 min-w-0 text-balance wrap-anywhere">
          {name}
        </bdi>
        {#if additionalCount}
          <bdi dir="ltr" class="shrink-0 whitespace-nowrap">+{count}</bdi>
        {/if}
      </span>
    </span>
  {:else}
    <span class="min-w-0 wrap-anywhere">{label}</span>
  {/if}
</Button>
