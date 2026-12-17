<script lang="ts" generics="Row extends { id: string }">
  import { type Snippet, tick } from "svelte";

  import * as m from "#lib/paraglide/messages.js";
  import { getTextDirection } from "#lib/paraglide/runtime.js";
  import { formatExactAmount } from "$logic/shared/format-amount.js";
  import Dialog from "$ui/shared/dialog.svelte";

  import GatheringResponseNavigation from "./gathering-response-navigation.svelte";

  let {
    rows,
    total = rows.length,
    onrequest,
    pageFailed,
    unavailable,
    readingId = $bindable(),
    description,
    focusTarget,
    children,
  }: {
    rows: readonly Row[];
    total?: number;
    onrequest?: (count: number) => Promise<void>;
    pageFailed?: boolean;
    unavailable?: string;
    readingId: string | undefined;
    description?: string;
    focusTarget: () => HTMLElement | null | undefined;
    children: Snippet<[Row]>;
  } = $props();

  const index = $derived(
    readingId === undefined
      ? -1
      : rows.findIndex((row) => row.id === readingId),
  );
  const selected = $derived(index < 0 ? undefined : rows[index]);
  let reader = $state.raw<HTMLElement | null>(null);
  const positionHeadingId = $props.id();

  async function navigate(next: number) {
    if (onrequest && next >= rows.length && next < total) {
      const current = readingId;
      await onrequest(next + 1);
      await tick();
      if (current !== readingId || index < 0) return;
      next = index + 1;
    }
    if (next < 0 || next >= rows.length) return;
    const row = rows[next];
    readingId = row.id;
    await tick();
    if (selected?.id !== row.id) return;
    reader?.querySelector("[data-dialog-scroll-body]")?.scrollTo({ top: 0 });
    document.getElementById(positionHeadingId)?.focus();
  }
</script>

{#snippet navigation()}
  <GatheringResponseNavigation
    {index}
    count={total}
    ongo={navigate}
    showPosition={false}
  />
{/snippet}

<Dialog
  internal
  headingRole="compact"
  variant="reader"
  bind:contentRef={reader}
  bind:open={
    () => selected !== undefined || (readingId !== undefined && !!unavailable),
    (open: boolean) => {
      if (!open) readingId = undefined;
    }
  }
  dir={getTextDirection()}
  title={m.gathering_analysis_read()}
  {description}
  closeLabel={m.workspace_dialog_close()}
  footer={selected && total > 1 ? navigation : undefined}
  contentProps={{
    class: "wrap-anywhere",
    onOpenAutoFocus: (event: Event) => {
      const heading = document.getElementById(positionHeadingId);
      if (heading) {
        heading.focus();
        event.preventDefault();
      }
    },
    onCloseAutoFocus: (event: Event) => {
      // Closing, removing a row, or unmounting a participant-only reader
      // must all clear the selection in its owner.
      readingId = undefined;
      const target = focusTarget();
      if (target?.isConnected) {
        target.focus({ preventScroll: true });
        if (target.ownerDocument.activeElement === target)
          event.preventDefault();
      }
    },
  }}
>
  {#if selected}
    <div class="grid min-w-0 gap-4 p-1">
      <h3
        id={positionHeadingId}
        tabindex="-1"
        class="
          rounded-sm font-semibold text-ink-dark
          focus-visible:outline-2 focus-visible:outline-primary-dark
        "
        >{m.gathering_response_position({
          current: formatExactAmount(index + 1),
          total: formatExactAmount(total),
        })}</h3
      >
      {@render children(selected)}
      {#if pageFailed && index === rows.length - 1 && rows.length < total}
        <p role="status">{m.participant_conversation_load_error()}</p>
      {/if}
    </div>
  {:else if unavailable}
    <p role="status" class="p-1 text-statement text-ink-light italic">
      {unavailable}
    </p>
  {/if}
</Dialog>
