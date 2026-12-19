<script module lang="ts">
  import type { PrioritizationMethod } from "$logic/agora/prioritization-method.js";

  // Keep the longer excerpt when text enlargement reflows BWS or QV rows.
  const ballotPreviews = {
    bws: {
      lines: 10,
      contentClass:
        "text-statement-vote compact-ballot:text-[0.9375rem]/snug compact-ballot:@3xs/bws:[--preview-lines:2]",
    },
    pairwise: {
      lines: 5,
      contentClass:
        "text-statement-vote compact-ballot:text-base/snug compact-ballot:[--preview-lines:4]",
    },
    qv: {
      lines: 5,
      contentClass:
        "text-statement-vote compact-ballot:text-[0.9375rem]/snug compact-ballot:@min-[15rem]/qv:[--preview-lines:3]",
    },
  } satisfies Record<
    PrioritizationMethod,
    { lines: number; contentClass: string }
  >;
</script>

<script lang="ts">
  import type { Snippet } from "svelte";

  import * as m from "#lib/paraglide/messages.js";
  import { getTextDirection } from "#lib/paraglide/runtime.js";
  import Button from "$ui/shared/button.svelte";
  import Dialog from "$ui/shared/dialog.svelte";
  import ExpandableText from "$ui/shared/expandable-text.svelte";

  import { normalizePrioritizationItemHtml } from "../../../../../shared/src/richTextHtml.js";

  type BallotPreview = {
    reader?: { label: string; open: (opener: HTMLElement) => void };
    voting?: never;
    lines?: never;
  } &
    // QV rows can open linked responses, but never render a byline or actions.
    (
      | { ballotPreview: "qv"; detailsHeader?: never }
      | {
          ballotPreview: Exclude<PrioritizationMethod, "qv">;
          /** Participant comparisons offer details even when the item fits. */
          detailsHeader?: Snippet;
        }
    );
  const instanceId = $props.id();
  let {
    content,
    contentId = instanceId,
    lines,
    voting = false,
    ballotPreview,
    reader,
    detailsHeader,
    translation,
  }: {
    content: string;
    contentId?: string;
    translation?: Snippet;
  } & (
    | BallotPreview
    | {
        ballotPreview?: never;
        detailsHeader?: never;
        reader?: never;
        voting?: boolean;
        lines?: number;
      }
  ) = $props();
  // Both the preview and the reader render only the shared output sanitizer's
  // allowlisted HTML, never the incoming statement document directly.
  const sanitizedHtml = $derived(normalizePrioritizationItemHtml(content));
  const preview = $derived(ballotPreview && ballotPreviews[ballotPreview]);
  const previewLines = $derived(preview?.lines ?? lines);
  const hasStatementReader = $derived(
    !reader && (ballotPreview === "bws" || ballotPreview === "pairwise"),
  );
  const readerBodyId = `${instanceId}-reader`;
  let open = $state(false);
  let opener: HTMLElement | undefined;

  function readStatement(trigger: HTMLElement) {
    opener = trigger;
    open = true;
  }

  function restoreReaderFocus(event: Event) {
    // A wider viewport can make the disclosure unnecessary while reading.
    // Restore the statement itself without focusing (or choosing) a radio.
    for (const target of [opener, document.getElementById(contentId)]) {
      if (!target?.isConnected) continue;
      target.focus({ preventScroll: true });
      if (document.activeElement === target) {
        event.preventDefault();
        return;
      }
    }
  }
</script>

{#snippet formattedContent()}
  <div dir="auto" class="agora-rich-text text-start whitespace-normal">
    {@html sanitizedHtml}
  </div>
{/snippet}

{#snippet fullText(forVote: boolean, id?: string)}
  <div
    {id}
    class={[
      "min-w-0 wrap-anywhere text-ink-base",
      forVote ? "text-statement-vote" : "text-statement",
    ]}
  >
    {@render formattedContent()}
  </div>
{/snippet}

{#if previewLines}
  <!-- The clamp measures the voting type, not the smaller disclosure label. -->
  <ExpandableText
    class="text-ink-base"
    contentClass={preview?.contentClass ??
      (voting ? "text-statement-vote" : "text-statement")}
    toggleClass={preview
      ? "text-statement compact-ballot:mt-0 compact-ballot:min-h-11"
      : "text-statement"}
    {contentId}
    lines={previewLines}
    reader={hasStatementReader
      ? {
          open: readStatement,
          detailsLabel: detailsHeader ? m.common_view_details() : undefined,
        }
      : reader}
    children={formattedContent}
  />
{:else}
  {@render fullText(voting, contentId)}
{/if}

{#if !open}{@render translation?.()}{/if}
{#if hasStatementReader}
  <Dialog
    internal
    bind:open
    variant="reader"
    headingRole="compact"
    dir={getTextDirection()}
    title={m.authoring_statement()}
    closeLabel={m.workspace_dialog_close()}
    contentProps={{
      onOpenAutoFocus: (event: Event) => {
        const body = document.getElementById(readerBodyId);
        if (body) {
          event.preventDefault();
          body.focus({ preventScroll: true });
        }
      },
      onCloseAutoFocus: restoreReaderFocus,
    }}
  >
    <div id={readerBodyId} tabindex="-1" class="p-1">
      {@render detailsHeader?.()}
      {@render fullText(true)}
      {#if open}{@render translation?.()}{/if}
    </div>
    {#snippet footer()}
      <Button
        variant="solid"
        size="control"
        class="min-h-11"
        onclick={() => (open = false)}
      >
        {m.help_dialog_done()}
      </Button>
    {/snippet}
  </Dialog>
{/if}
