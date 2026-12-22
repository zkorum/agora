<script lang="ts">
  import { flushSync } from "svelte";

  import * as m from "#lib/paraglide/messages.js";
  import { goto } from "$app/navigation";
  import { page } from "$app/state";
  import { encodePlainText } from "$logic/agora/prioritization-item.js";
  import type { PrioritizationMethod } from "$logic/agora/prioritization-method.js";
  import { prioritizationMethodChoices } from "$ui/agora/prioritization-method.js";
  import Button from "$ui/shared/button.svelte";
  import DialogBackButton from "$ui/shared/dialog-back-button.svelte";
  import HelpDialog from "$ui/shared/help-dialog.svelte";
  import Icon from "$ui/shared/icon.svelte";
  import { showStatusToast } from "$ui/shared/toast.js";

  import ParticipantComparisonVoting from "./participant-comparison-voting.svelte";
  import QvAllocationEditor from "./qv-allocation-editor.svelte";

  let {
    selectedMethod,
    dir,
    nested = false,
  }: {
    selectedMethod: PrioritizationMethod | undefined;
    dir: "ltr" | "rtl";
    nested?: boolean;
  } = $props();
  const id = $props.id();
  const methods = $derived(prioritizationMethodChoices());
  const items = $derived(
    [m.demo_trees(), m.demo_buses(), m.demo_crossings(), m.demo_benches()].map(
      (text, i) => ({
        id: String(i),
        content: encodePlainText(text),
        identity: { kind: "seed" as const },
      }),
    ),
  );
  let nestedOpen = $state(false);
  const open = $derived(
    nested
      ? nestedOpen
      : page.state.prioritizationGuidePath === page.url.pathname,
  );
  let opening = false;
  // Browser Back clears the visit without calling the dialog's close handler.
  // Tie all example state to the open interval, including on Back/Forward.
  const practice = $derived.by(() => {
    if (!open) return undefined;
    const state = $state<{
      detail?: { method: PrioritizationMethod; opener: HTMLElement };
      visited: PrioritizationMethod[];
      qvComplete: boolean;
      closing: boolean;
    }>({ visited: [], qvComplete: false, closing: false });
    return state;
  });
  const preview = $derived(practice?.detail?.method);
  const qvRows = $derived(
    items.slice(0, 3).map((item) => ({ ...item, votes: 0 })),
  );
  const exampleCompletion = $derived({
    title: m.authoring_example_complete(),
    description: m.authoring_method_preview_complete_help(),
    action: { label: m.authoring_back_to_methods(), onclick: showMethods },
  });
  let backButton = $state.raw<HTMLElement | null>(null);

  async function setOpen(next: boolean) {
    // Inside the create dialog, keep its selected method and navigation guard mounted.
    if (nested) {
      nestedOpen = next;
      return;
    }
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
  <ul hidden={preview !== undefined} class="space-y-2">
    {#each methods as method (method.value)}
      {@const current = method.value === selectedMethod}
      {@const labelId = `${id}-${method.value}`}
      <li>
        <Button
          variant="unstyled"
          class="
            flex w-full cursor-pointer items-center gap-3 rounded-xl border
            border-sky-lighter bg-sky-white p-3 text-start
            hover:border-primary-base
            focus-visible:outline-2 focus-visible:-outline-offset-2
            focus-visible:outline-primary-base
          "
          aria-current={current ? "true" : undefined}
          aria-labelledby={labelId}
          aria-describedby={current
            ? `${labelId}-status ${labelId}-description`
            : `${labelId}-description`}
          onclick={(event: MouseEvent & { currentTarget: HTMLElement }) => {
            showPreview({ method: method.value, trigger: event.currentTarget });
          }}
        >
          <Icon name={method.icon} size={20} />
          <span class="min-w-0 flex-1 wrap-anywhere">
            <span class="flex flex-wrap items-center gap-x-2 gap-y-1">
              <span id={labelId} class="font-semibold text-ink-dark">
                {method.value === "pairwise"
                  ? m.authoring_pair_short()
                  : method.value === "bws"
                    ? m.authoring_best_short()
                    : method.label}
              </span>
              {#if current}
                <span
                  id={`${labelId}-status`}
                  class="
                    rounded-chip bg-primary-lightest px-2 py-0.5 text-xs
                    font-medium text-primary-dark
                  ">{m.authoring_selected_in_setup()}</span
                >
              {/if}
            </span>
            <span
              id={`${labelId}-description`}
              class="mt-1 block text-sm text-ink-light"
            >
              {method.value === "pairwise"
                ? m.authoring_pair_help()
                : method.value === "bws"
                  ? m.authoring_best_help()
                  : m.authoring_qv_guide()}
            </span>
          </span>
          <Icon name="chevronForward" size={16} />
        </Button>
      </li>
    {/each}
  </ul>
  {#each methods as method (method.value)}
    {#if practice?.visited.includes(method.value)}
      {@const currentPractice = practice}
      <div hidden={preview !== method.value} class="@container min-w-0">
        {#if method.value === "qv"}
          <QvAllocationEditor
            rows={qvRows}
            allowOpposition
            mode={currentPractice.qvComplete
              ? {
                  kind: "submitted",
                  completion: exampleCompletion,
                }
              : {
                  kind: "editing",
                  onsubmit: () => (currentPractice.qvComplete = true),
                }}
          />
        {:else}
          <section aria-label={method.label}>
            <ParticipantComparisonVoting
              method={method.value}
              {items}
              completion={exampleCompletion}
              paused={preview !== method.value}
              participation={{ kind: "practice" }}
            />
          </section>
        {/if}
      </div>
    {/if}
  {/each}
</HelpDialog>
