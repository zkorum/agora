<script lang="ts">
  import { flushSync } from "svelte";

  import * as m from "#lib/paraglide/messages.js";
  import { goto } from "$app/navigation";
  import { page } from "$app/state";
  import PrioritizationMethodPicker from "$components/shared/prioritization-method-picker.svelte";
  import {
    type PrioritizationMethod,
    prioritizationMethods,
  } from "$logic/agora/prioritization-method.js";
  import DialogBackButton from "$ui/shared/dialog-back-button.svelte";
  import HelpDialog from "$ui/shared/help-dialog.svelte";
  import { showStatusToast } from "$ui/shared/toast.js";

  import PrioritizationMethodChoices from "./prioritization-method-choices.svelte";
  import PrioritizationPracticeBallot from "./prioritization-practice-ballot.svelte";

  let {
    selectedMethod,
    dir,
  }: {
    selectedMethod: PrioritizationMethod | undefined;
    dir: "ltr" | "rtl";
  } = $props();
  const id = $props.id();
  const open = $derived(
    page.state.prioritizationGuidePath === page.url.pathname,
  );
  let opening = false;
  const practice = $derived.by(() => {
    if (!open) return undefined;
    const state = $state<{
      detail?: { method: PrioritizationMethod; opener: HTMLElement };
      visited: PrioritizationMethod[];
      closing: boolean;
    }>({ visited: [], closing: false });
    return state;
  });
  const preview = $derived(practice?.detail?.method);
  let backButton = $state.raw<HTMLElement | null>(null);

  async function setOpen(next: boolean) {
    if (!next) {
      if (practice && !practice.closing) {
        practice.closing = true;
        history.back();
      }
      return;
    }
    if (opening || open) return;
    opening = true;
    try {
      // Reload and Forward restore this route's index, never a practice ballot.
      // A component-local token would leave a duplicate Setup entry on reload.
      await goto((page.shallow?.url ?? page.url).href, {
        shallow: true,
        persistState: true,
        state: { prioritizationGuidePath: page.url.pathname },
      });
    } catch {
      showStatusToast({
        id: "prioritization-guide-open",
        message: m.authoring_action_failed(),
      });
    } finally {
      opening = false;
    }
  }

  function showPreview({
    method,
    trigger,
  }: {
    method: PrioritizationMethod;
    trigger: HTMLElement;
  }) {
    if (!practice || practice.closing) return;
    if (!practice.visited.includes(method)) practice.visited.push(method);
    practice.detail = { method, opener: trigger };
    flushSync();
    backButton?.focus();
    trigger.closest("[data-dialog-scroll-body]")?.scrollTo({ top: 0 });
  }

  function showMethods() {
    if (!practice?.detail || practice.closing) return;
    const { opener } = practice.detail;
    practice.detail = undefined;
    flushSync();
    opener.focus();
  }
</script>

{#snippet back()}
  <DialogBackButton
    label={m.authoring_methods()}
    bind:ref={backButton}
    onclick={showMethods}
  />
{/snippet}

<HelpDialog
  {dir}
  title={preview ? m.authoring_preview() : m.authoring_methods_explained()}
  description={preview ? undefined : m.authoring_demo_help()}
  presentation={preview
    ? { kind: "preview", back, onback: showMethods }
    : { kind: "index" }}
  bind:open={() => open, setOpen}
>
  <div hidden={preview !== undefined}>
    <PrioritizationMethodPicker />
    <PrioritizationMethodChoices
      {id}
      variant="guide"
      {selectedMethod}
      onpreview={showPreview}
    />
  </div>
  {#each prioritizationMethods as method (method)}
    {#if practice?.visited.includes(method)}
      <div hidden={preview !== method} class="@container min-w-0">
        <PrioritizationPracticeBallot
          {method}
          paused={preview !== method}
          onback={showMethods}
        />
      </div>
    {/if}
  {/each}
</HelpDialog>
