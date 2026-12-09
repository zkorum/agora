<script lang="ts">
  import * as m from "#lib/paraglide/messages.js";
  import Button from "$ui/shared/button.svelte";

  import EditorDialog from "./editor-dialog.svelte";

  let {
    dir,
    onclosefocus,
  }: { dir: "ltr" | "rtl"; onclosefocus: (event: Event) => void } = $props();
  const dialogId = $props.id();
  const tipId = `${dialogId}-tip`;
  let open = $state(false);
</script>

<Button
  variant="ghost"
  size="sm"
  class="min-h-11 gap-1.5 px-2"
  aria-haspopup="dialog"
  aria-expanded={open}
  aria-controls={open ? dialogId : undefined}
  onclick={() => (open = true)}
>
  <span aria-hidden="true" class="icon-[lucide--circle-help] size-4 shrink-0"
  ></span>{m.opinion_writing_tips_short()}
</Button>

<EditorDialog
  bind:open
  dirty={false}
  dismissPolicy="close"
  {dir}
  variant="participant-action"
  title={m.opinion_writing_tips()}
  closeLabel={m.workspace_dialog_close()}
  contentProps={{
    id: dialogId,
    onOpenAutoFocus: (event: Event) => {
      const tip = document.getElementById(tipId);
      if (!tip) return;
      event.preventDefault();
      tip.focus({ preventScroll: true });
    },
    onCloseAutoFocus: onclosefocus,
  }}
>
  <div class="grid gap-3 text-base/normal text-ink-dark">
    <p id={tipId} tabindex="-1">{m.opinion_writing_tip()}</p>
    <p>{m.opinion_writing_split_example()}</p>
    <p class="rounded-lg bg-primary-lightest px-3 py-2 text-primary-dark">
      {m.opinion_writing_example()}
    </p>
  </div>
  {#snippet footer()}
    <Button
      variant="solid"
      size="control"
      class="max-md:w-full"
      onclick={() => (open = false)}>{m.opinion_back_to_statement()}</Button
    >
  {/snippet}
</EditorDialog>
