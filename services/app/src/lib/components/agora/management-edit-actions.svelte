<script lang="ts">
  import * as m from "#lib/paraglide/messages.js";
  import Button from "$ui/shared/button.svelte";

  let {
    scope,
    saveId,
    saving,
    saveDisabled,
    discardDisabled,
    onsave,
    ondiscard,
  }: {
    scope: "project" | "draft" | "published";
    saveId?: string;
    saving: boolean;
    saveDisabled: boolean;
    discardDisabled: boolean;
    onsave: () => void;
    ondiscard: () => void;
  } = $props();
  const saveLabel = $derived(
    scope === "draft"
      ? m.participant_statement_draft_save()
      : m.project_survey_outer_save(),
  );
</script>

{#snippet label(short: string, full: string)}
  <span class="truncate">
    <span
      class="
        hidden
        max-md:inline
        @max-2xl/workspace-header:inline
        @max-[27rem]/workspace-actions:inline
      ">{short}</span
    >
    <span
      class="
        max-md:hidden
        @max-2xl/workspace-header:hidden
        @max-[27rem]/workspace-actions:hidden
      ">{full}</span
    >
  </span>
{/snippet}

<Button
  variant="danger"
  size="control"
  class="
    min-w-0
    max-md:max-w-[29vw] max-md:px-2
    @max-[22em]/workspace-header:px-1 @max-[22em]/workspace-header:text-xs
    @max-[27rem]/workspace-actions:px-2
  "
  aria-label={m.editor_discard_changes()}
  aria-haspopup={scope === "project" ? undefined : "dialog"}
  title={m.editor_discard_changes()}
  disabled={discardDisabled}
  onclick={ondiscard}
>
  {@render label(m.editor_discard_short(), m.editor_discard_changes())}
</Button>
<Button
  id={saveId}
  data-keep-header-visible=""
  variant="solid"
  size="control"
  class="
    min-w-0
    max-md:max-w-[25vw] max-md:px-2
    @max-[22em]/workspace-header:min-w-10 @max-[22em]/workspace-header:px-1
    @max-[22em]/workspace-header:text-xs
    @max-[27rem]/workspace-actions:px-2
  "
  aria-label={saveLabel}
  title={saveLabel}
  aria-haspopup={scope === "published" ? "dialog" : undefined}
  disabled={!saving && saveDisabled}
  loading={saving}
  onclick={onsave}
>
  {@render label(m.project_survey_outer_save(), saveLabel)}
</Button>
