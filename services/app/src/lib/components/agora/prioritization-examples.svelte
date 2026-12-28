<script lang="ts">
  import * as m from "#lib/paraglide/messages.js";
  import { goto } from "$app/navigation";
  import { page } from "$app/state";
  import type { PrioritizationMethod } from "$logic/agora/prioritization-method.js";
  import { isDynamicImportError } from "$logic/shared/dynamic-import-error.js";
  import Button from "$ui/shared/button.svelte";
  import Dialog from "$ui/shared/dialog.svelte";
  import DialogBackButton from "$ui/shared/dialog-back-button.svelte";
  import LoadingStatus from "$ui/shared/loading-status.svelte";

  import PrioritizationMethodChoices from "./prioritization-method-choices.svelte";

  const id = $props.id();
  let selected = $state<PrioritizationMethod>();
  let opening = $state(false);
  let failed = $state(false);
  let attempt = $state(0);
  let backButton = $state.raw<HTMLElement | null>(null);
  const open = $derived(
    selected !== undefined &&
      page.state.prioritizationGuidePath === page.url.pathname,
  );
  const visit = $derived.by(() => {
    if (!open) return undefined;
    const state = $state({ closing: false });
    return state;
  });

  async function preview({ method }: { method: PrioritizationMethod }) {
    if (opening || open) return;
    selected = method;
    failed = false;
    opening = true;
    try {
      await goto((page.shallow?.url ?? page.url).href, {
        shallow: true,
        state: { prioritizationGuidePath: page.url.pathname },
      });
    } catch {
      failed = true;
    } finally {
      opening = false;
    }
  }

  function close() {
    if (!visit || visit.closing) return;
    visit.closing = true;
    history.back();
  }

  async function loadPracticeBallot() {
    const currentVisit = visit;
    try {
      return await import("./prioritization-practice-ballot.svelte");
    } catch (error) {
      if (
        !currentVisit ||
        currentVisit !== visit ||
        currentVisit.closing ||
        !isDynamicImportError(error) ||
        !navigator.onLine
      ) {
        throw error;
      }
      return import("./prioritization-practice-ballot.svelte");
    }
  }

  function retry() {
    backButton?.focus();
    attempt++;
  }
</script>

<p class="mb-3 text-sm text-ink-light">{m.authoring_demo_help()}</p>
<div class="@container/methods">
  <PrioritizationMethodChoices
    {id}
    variant="examples"
    loadingMethod={opening ? selected : undefined}
    onpreview={preview}
  />
</div>
{#if failed}
  <p role="alert" class="mt-2 text-sm text-red-darkest"
    >{m.authoring_action_failed()}</p
  >
{/if}

{#snippet back()}
  <DialogBackButton
    bind:ref={backButton}
    label={m.authoring_methods()}
    onclick={close}
  />
{/snippet}

<Dialog
  variant="preview"
  title={m.authoring_preview()}
  backAction={back}
  bind:open={
    () => open,
    (next) => {
      if (!next) close();
    }
  }
  contentProps={{
    onCloseAutoFocus(event: Event) {
      const trigger = document.getElementById(`${id}-${selected}`);
      if (!trigger) return;
      event.preventDefault();
      trigger.focus({ preventScroll: true });
    },
  }}
>
  {#if open && selected}
    {@const method = selected}
    {#key attempt}
      {#await loadPracticeBallot()}
        <LoadingStatus label={m.project_document_loading()} />
      {:then { default: PracticeBallot }}
        <div class="@container min-w-0">
          <PracticeBallot {method} paused={false} onback={close} />
        </div>
      {:catch}
        <div class="grid justify-items-center gap-3 py-6 text-center">
          <p role="alert" class="text-sm text-red-darkest">
            {m.authoring_action_failed()}
          </p>
          <Button variant="neutral" size="control" onclick={retry}
            >{m.project_create_retry()}</Button
          >
        </div>
      {/await}
    {/key}
  {/if}
</Dialog>
