<script lang="ts">
  import * as m from "#lib/paraglide/messages.js";
  import { goto } from "$app/navigation";
  import { page } from "$app/state";
  import type { PrioritizationMethod } from "$logic/agora/prioritization-method.js";
  import { prioritizationMethodChoices } from "$ui/agora/prioritization-method.js";
  import Button from "$ui/shared/button.svelte";
  import Dialog from "$ui/shared/dialog.svelte";
  import DialogBackButton from "$ui/shared/dialog-back-button.svelte";
  import Icon from "$ui/shared/icon.svelte";
  import LoadingStatus from "$ui/shared/loading-status.svelte";
  import Spinner from "$ui/shared/spinner.svelte";

  const id = $props.id();
  const methods = $derived(prioritizationMethodChoices());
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

  async function preview(method: PrioritizationMethod) {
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

  function retry() {
    backButton?.focus();
    attempt++;
  }
</script>

<p class="mb-3 text-sm text-ink-light">{m.authoring_demo_help()}</p>
<ul
  aria-label={m.authoring_methods()}
  class="
    grid gap-2
    sm:grid-cols-3 sm:gap-3
  "
>
  {#each methods as method (method.value)}
    {@const labelId = `${id}-${method.value}-label`}
    {@const loading = opening && selected === method.value}
    <li class="min-w-0">
      <Button
        id={`${id}-${method.value}`}
        variant="unstyled"
        aria-haspopup="dialog"
        aria-labelledby={labelId}
        aria-describedby={`${labelId}-description`}
        {loading}
        onclick={() => preview(method.value)}
        class="
          flex size-full cursor-pointer items-center gap-3 rounded-xl border
          border-sky-lighter bg-sky-white p-3 text-start
          hover:border-primary-base
          focus-visible:outline-2 focus-visible:outline-primary-base
          sm:flex-col sm:items-start sm:p-4
        "
      >
        <Icon name={method.icon} size={20} />
        <span class="min-w-0 flex-1 wrap-anywhere">
          <span id={labelId} class="font-semibold text-ink-dark"
            >{method.label}</span
          >
          <span
            id={`${labelId}-description`}
            class="mt-1 block text-sm text-ink-light">{method.description}</span
          >
        </span>
        {#if loading}
          <Spinner />
        {:else}
          <Icon name="chevronForward" size={16} />
        {/if}
      </Button>
    </li>
  {/each}
</ul>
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
      {#await import("./prioritization-practice-ballot.svelte")}
        <LoadingStatus label={m.project_document_loading()} />
      {:then { default: PracticeBallot }}
        <div class="@container min-w-0">
          <PracticeBallot {method} paused={false} onback={close} />
        </div>
      {:catch}
        <p role="alert">{m.authoring_action_failed()}</p>
        <Button variant="neutral" size="control" onclick={retry}
          >{m.project_create_retry()}</Button
        >
      {/await}
    {/key}
  {/if}
</Dialog>
