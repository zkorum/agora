<script lang="ts">
  import { type Snippet, tick } from "svelte";

  import type { PublishedMappingSetup } from "#lib/api/published-mapping-setup.js";
  import * as m from "#lib/paraglide/messages.js";
  import { getTextDirection } from "#lib/paraglide/runtime.js";
  import RichTextDisplay from "$ui/agora/rich-text-display.svelte";
  import Button from "$ui/shared/button.svelte";
  import Icon from "$ui/shared/icon.svelte";
  import RichTextEditor from "$ui/shared/rich-text-editor.svelte";

  import {
    htmlToCountedText,
    normalizeRichTextInput,
  } from "../../../../../shared/src/richText.js";
  import {
    getSeedOpinionComparisonKey,
    MAX_SEED_OPINIONS_PER_SUBMISSION,
  } from "../../../../../shared/src/seedOpinions.js";
  import EditorDialog from "./editor-dialog.svelte";
  import MappingDraftSeedSuggestions from "./mapping-draft-seed-suggestions.svelte";
  import type { MappingProposal } from "./published-mapping-review.js";
  import PublishedSeedPanel from "./published-seed-panel.svelte";
  import PublishedSeedRow from "./published-seed-row.svelte";

  let {
    setup,
    conversationSlugId,
    disabled,
    busy,
    additions = $bindable(),
    changes = $bindable(),
    onstale,
    children,
  }: {
    setup: PublishedMappingSetup;
    conversationSlugId: string;
    disabled: boolean;
    busy: boolean;
    additions: MappingProposal["additions"];
    changes: MappingProposal["changes"];
    onstale: () => void;
    children: Snippet;
  } = $props();
  type Seed = PublishedMappingSetup["seedOpinions"][number];
  type Target = { kind: "existing"; seed: Seed } | { kind: "new"; id: string };
  let editing = $state.raw<{
    target: Target;
    original: string;
    opener: HTMLElement;
  }>();
  let open = $state(false);
  let value = $state("");
  let field: HTMLElement | undefined;
  const headingId = $props.id();
  const rows = $derived(
    setup.seedOpinions.flatMap((seed) => {
      const change = changes.find((row) => row.slugId === seed.slugId);
      return change?.action === "delete"
        ? []
        : [{ seed, change, content: change?.content ?? seed.content }];
    }),
  );
  const removed = $derived(
    changes.filter(
      (change) =>
        change.action === "delete" ||
        !setup.seedOpinions.some((seed) => seed.slugId === change.slugId),
    ),
  );
  function undo(slugId: string) {
    changes = changes.filter((change) => change.slugId !== slugId);
  }
  const parsed = $derived(
    normalizeRichTextInput({ html: value, mode: "opinion" }),
  );
  const duplicate = $derived.by(() => {
    if (!parsed.success || !editing) return false;
    const { target } = editing;
    const others = [
      ...rows.filter(
        ({ seed }) =>
          target.kind !== "existing" || seed.slugId !== target.seed.slugId,
      ),
      ...additions.filter(
        (row) => target.kind !== "new" || row.id !== target.id,
      ),
    ];
    const key = getSeedOpinionComparisonKey(parsed.content.plainText);
    return others.some(
      (row) =>
        getSeedOpinionComparisonKey(htmlToCountedText(row.content)) === key,
    );
  });
  // A refresh can lock the target while the dialog is open. Keep the
  // author's wording locally; Review will forbid applying it to a locked row.
  const canStage = $derived(!busy && parsed.success && !duplicate);
  function show(target: Target, original: string, opener: HTMLElement) {
    editing = { target, original, opener };
    value = original;
    open = true;
  }
  function stage() {
    if (!editing || !parsed.success || !canStage) return false;
    const { target } = editing;
    const content = parsed.content.html;
    if (target.kind === "new") {
      const found = additions.some((row) => row.id === target.id);
      additions = found
        ? additions.map((row) =>
            row.id === target.id ? { ...row, content } : row,
          )
        : [...additions, { id: target.id, content }];
    } else {
      const { slugId } = target.seed;
      const original =
        changes.find((change) => change.slugId === slugId)?.original ??
        target.seed.content;
      const kept = changes.filter((row) => row.slugId !== slugId);
      changes =
        content === original
          ? kept
          : [...kept, { slugId, original, action: "edit", content }];
    }
    return true;
  }
  async function addSuggestion(text: string) {
    value = `<p>${text.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;")}</p>`;
    await tick();
    field?.focus();
  }
</script>

<PublishedSeedPanel
  {headingId}
  title={m.authoring_seed_opinions()}
  description={m.authoring_seed_help()}
  count={rows.length + additions.length}
>
  {@render children()}
  {#each rows as { seed, change, content } (seed.slugId)}
    {@const atLimit =
      !change && changes.length >= MAX_SEED_OPINIONS_PER_SUBMISSION}
    <PublishedSeedRow
      {busy}
      editDisabled={disabled ||
        setup.isClosed ||
        !seed.editing.allowed ||
        atLimit}
      removeDisabled={disabled || atLimit}
      reason={!seed.editing.allowed && seed.editing.reason === "has_votes"
        ? m.published_mapping_statement_has_votes()
        : undefined}
      onedit={(event: MouseEvent & { currentTarget: HTMLButtonElement }) => {
        show({ kind: "existing", seed }, content, event.currentTarget);
      }}
      onremove={() => {
        changes = [
          ...changes.filter((row) => row.slugId !== seed.slugId),
          {
            slugId: seed.slugId,
            original: change?.original ?? seed.content,
            action: "delete",
          },
        ];
        document.getElementById(headingId)?.focus({ preventScroll: true });
      }}
      onundo={change
        ? () => {
            undo(seed.slugId);
          }
        : undefined}
    >
      <RichTextDisplay html={content} presentation="statement" />
    </PublishedSeedRow>
  {/each}
  {#each removed as change (change.slugId)}
    <PublishedSeedRow
      {busy}
      reason={change.action === "delete"
        ? m.authoring_delete_statement()
        : m.mapping_draft_statement_refused()}
      onundo={() => {
        undo(change.slugId);
      }}
    >
      <RichTextDisplay
        html={change.action === "edit" ? change.content : change.original}
        presentation="statement"
      />
    </PublishedSeedRow>
  {/each}
  {#each additions as row (row.id)}
    <PublishedSeedRow
      {busy}
      editDisabled={disabled || setup.isClosed}
      onedit={(event: MouseEvent & { currentTarget: HTMLButtonElement }) => {
        show({ kind: "new", id: row.id }, row.content, event.currentTarget);
      }}
      onremove={() => {
        additions = additions.filter((item) => item.id !== row.id);
        document.getElementById(headingId)?.focus({ preventScroll: true });
      }}
    >
      <RichTextDisplay html={row.content} presentation="statement" />
    </PublishedSeedRow>
  {/each}
  <Button
    class="justify-self-start"
    variant="quiet"
    size="control"
    aria-haspopup="dialog"
    disabled={disabled ||
      setup.isClosed ||
      additions.length >= MAX_SEED_OPINIONS_PER_SUBMISSION}
    onclick={(e: MouseEvent & { currentTarget: HTMLButtonElement }) => {
      show({ kind: "new", id: crypto.randomUUID() }, "", e.currentTarget);
    }}><Icon name="plus" />{m.authoring_add_statement()}</Button
  >
</PublishedSeedPanel>
{#if editing}
  <EditorDialog
    bind:open
    dirty={value !== editing.original}
    dir={getTextDirection()}
    title={editing.target.kind === "new" && !editing.original
      ? m.authoring_add_statement()
      : m.authoring_edit_statement()}
    closeLabel={m.workspace_dialog_close()}
    contentProps={{
      onCloseAutoFocus(event: Event) {
        if (editing?.opener.isConnected) {
          event.preventDefault();
          editing.opener.focus();
        }
      },
    }}
  >
    {#if open}
      <RichTextEditor
        label={m.authoring_statement()}
        placeholder={m.opinion_placeholder()}
        {value}
        onValueChange={(next: string) => {
          value = next;
        }}
        onready={(element: HTMLElement) => {
          field = element;
          element.focus();
        }}
        disabled={busy}
        countLabel=""
        invalidMessage={duplicate
          ? m.activity_duplicate_seed()
          : !parsed.success && parsed.reason !== "plain_text_empty"
            ? m.authoring_item_too_large()
            : undefined}
      />
      {#if editing.target.kind === "new" && !editing.original && setup.canRequestSeedSuggestions}
        {#key setup.sourceVersion}
          <MappingDraftSeedSuggestions
            target={{
              conversationSlugId,
              expectedSourceVersion: setup.sourceVersion,
            }}
            conversationTitle={setup.conversationTitle}
            seedOpinions={[...rows, ...additions].map((row) => row.content)}
            editorValue={value}
            {disabled}
            onadd={addSuggestion}
            {onstale}
          />
        {/key}
      {/if}
    {/if}
    {#snippet footer(cancel)}
      <Button variant="neutral" onclick={cancel}
        >{m.project_create_cancel()}</Button
      >
      <Button
        variant="solid"
        disabled={!canStage}
        onclick={() => {
          if (stage()) open = false;
        }}>{m.authoring_done()}</Button
      >
    {/snippet}
  </EditorDialog>
{/if}
