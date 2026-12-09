<script lang="ts">
  import { tick } from "svelte";

  import * as m from "#lib/paraglide/messages.js";
  import { sampleSeedSuggestions } from "$logic/agora/sample-seed-suggestions.js";
  import Button from "$ui/shared/button.svelte";
  import Icon from "$ui/shared/icon.svelte";

  import { htmlToCountedText } from "../../../../../shared/src/richText.js";
  import { getSeedOpinionComparisonKey } from "../../../../../shared/src/seedOpinions.js";
  import { hasVisiblePlainText } from "../../../../../shared/src/shared.js";

  let {
    title,
    body,
    existingStatements,
    disabled,
    onadd,
    returnFocus,
  }: {
    title: string;
    body: string;
    existingStatements: readonly string[];
    disabled: boolean;
    onadd: (statement: string) => boolean;
    returnFocus: () => void;
  } = $props();

  const id = $props.id();
  let history = $state.raw<readonly string[]>();
  let batch = $state.raw<readonly string[]>([]);
  let failedText = $state<string>();
  const hasContext = $derived(
    hasVisiblePlainText(title) ||
      existingStatements.some(hasVisiblePlainText) ||
      (body !== "" && hasVisiblePlainText(htmlToCountedText(body))),
  );
  const existingKeys = $derived(
    new Set(existingStatements.map(getSeedOpinionComparisonKey)),
  );
  const visible = $derived(
    batch.filter(
      (text) => !existingKeys.has(getSeedOpinionComparisonKey(text)),
    ),
  );
  function samples(seen: readonly string[]) {
    return sampleSeedSuggestions({
      title,
      body,
      existingStatements,
      history: seen,
    });
  }
  // Only check for another batch once an explicitly requested batch is used up.
  const more = $derived(
    history !== undefined && hasContext && !visible.length
      ? samples(history)
      : [],
  );

  type SuggestionAction = "add" | "dismiss";
  async function focusAction({
    index,
    action,
  }: {
    index: number;
    action: SuggestionAction;
  }) {
    await tick();
    const target =
      document.getElementById(
        `${id}-${action}-${Math.min(index, visible.length - 1)}`,
      ) ?? document.getElementById(`${id}-more`);
    if (target && !target.matches(":disabled"))
      target.focus({ preventScroll: true });
    else returnFocus();
  }
  function requestBatch() {
    if (disabled || !hasContext) return;
    const next = history === undefined ? samples([]) : more;
    history = [...(history ?? []), ...next];
    batch = next;
    failedText = undefined;
    void focusAction({ index: 0, action: "add" });
  }
  function resolve({
    text,
    action,
  }: {
    text: string;
    action: SuggestionAction;
  }) {
    const index = visible.indexOf(text);
    if (disabled || index < 0) return;
    let saved = true;
    if (action === "add") {
      try {
        saved = onadd(text);
      } catch {
        saved = false;
      }
    }
    failedText = saved ? undefined : text;
    if (saved) batch = batch.filter((item) => item !== text);
    void focusAction({ index, action });
  }
</script>

{#if history === undefined}
  <Button
    variant="quiet"
    size="control"
    disabled={disabled || !hasContext}
    aria-describedby={hasContext ? undefined : `${id}-context`}
    onclick={requestBatch}
  >
    <Icon name="sparkles" />
    {m.authoring_examples()}
  </Button>
  {#if !hasContext}
    <p id={`${id}-context`} class="text-sm text-ink-light"
      >{m.conversation_settings_name_required()}</p
    >
  {/if}
{:else if visible.length || more.length}
  <div
    role="group"
    aria-label={m.authoring_examples()}
    class="grid w-full gap-2 rounded-xl bg-sky-lightest px-3 py-2"
  >
    {#if visible.length}
      <p class="flex items-center gap-2 text-sm text-ink-light">
        <Icon name="sparkles" />{m.authoring_suggestions_help()}
      </p>
      <ul class="grid divide-y divide-sky-lighter">
        {#each visible as text, index (text)}
          <li class="flex flex-wrap items-center gap-x-2 py-1">
            <p
              id={`${id}-text-${index}`}
              class="min-w-0 grow basis-56 text-sm wrap-anywhere"
            >
              <bdi>{text}</bdi>
            </p>
            <div class="flex items-center gap-1">
              <Button
                id={`${id}-add-${index}`}
                variant="neutral"
                size="sm"
                {disabled}
                aria-describedby={failedText === text
                  ? `${id}-text-${index} ${id}-error`
                  : `${id}-text-${index}`}
                onclick={() => {
                  resolve({ text, action: "add" });
                }}>{m.authoring_add_suggestion()}</Button
              >
              <Button
                id={`${id}-dismiss-${index}`}
                variant="quiet"
                size="sm"
                {disabled}
                aria-describedby={`${id}-text-${index}`}
                onclick={() => {
                  resolve({ text, action: "dismiss" });
                }}>{m.authoring_dismiss_suggestion()}</Button
              >
            </div>
            {#if failedText === text}
              <p
                id={`${id}-error`}
                role="alert"
                class="w-full text-sm text-red-darkest"
              >
                {m.authoring_action_failed()}
              </p>
            {/if}
          </li>
        {/each}
      </ul>
    {:else}
      <Button
        id={`${id}-more`}
        variant="quiet"
        size="control"
        class="justify-self-start"
        {disabled}
        onclick={requestBatch}
        ><Icon name="sparkles" />{m.authoring_more_suggestions()}</Button
      >
    {/if}
  </div>
{:else if !history.length}
  <p role="status" class="text-sm text-ink-light">{m.selector_empty()}</p>
{/if}
