<script lang="ts">
  import { onDestroy } from "svelte";

  import * as m from "#lib/paraglide/messages.js";
  import { getTextDirection } from "#lib/paraglide/runtime.js";
  import { formatExactAmount } from "$logic/shared/format-amount.js";
  import RichTextDisplay from "$ui/agora/rich-text-display.svelte";
  import Button from "$ui/shared/button.svelte";
  import Dialog from "$ui/shared/dialog.svelte";
  import Disclosure from "$ui/shared/disclosure.svelte";

  interface Removal {
    content: string;
    linked: boolean;
    edited?: boolean;
  }
  let review = $state.raw<{
    linked: Removal[];
    manual: Removal[];
    resolve: (save: boolean) => void;
  }>();

  export function confirm(rows: readonly Removal[]): Promise<boolean> {
    if (review) return Promise.resolve(false);
    if (!rows.length) return Promise.resolve(true);
    return new Promise((resolve) => {
      review = {
        linked: rows.filter((row) => row.linked),
        manual: rows.filter((row) => !row.linked),
        resolve,
      };
    });
  }

  function finish(save: boolean) {
    review?.resolve(save);
    review = undefined;
  }

  onDestroy(() => {
    finish(false);
  });
</script>

{#snippet group(label: string, rows: readonly Removal[])}
  {#if rows.length}
    <Disclosure label={`${label} (${formatExactAmount(rows.length)})`}>
      <ul class="grid gap-3">
        {#each rows as row (row)}
          <li
            ><RichTextDisplay html={row.content} presentation="statement" /></li
          >
        {/each}
      </ul>
    </Disclosure>
  {/if}
{/snippet}

<Dialog
  internal="decision"
  headingRole="confirmation"
  title={m.activity_edit_review_title()}
  dir={getTextDirection()}
  bind:open={
    () => !!review,
    (open) => {
      if (!open) finish(false);
    }
  }
>
  {#if review}
    <h3 class="font-semibold">{m.statement_removals()}</h3>
    {@render group(m.linked_statement_origin(), review.linked)}
    {@render group(m.linked_seed_added_manually(), review.manual)}
    {#if review.linked.some((row) => row.edited) || review.manual.some((row) => row.edited)}
      <p>{m.statement_edits_lost()}</p>
    {/if}
  {/if}
  {#snippet footer()}
    <Button
      variant="neutral"
      size="control"
      onclick={() => {
        finish(false);
      }}>{m.project_create_cancel()}</Button
    >
    <Button
      variant="solid"
      size="control"
      onclick={() => {
        finish(true);
      }}>{m.conversation_settings_save()}</Button
    >
  {/snippet}
</Dialog>
