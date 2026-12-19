<script lang="ts">
  import { tick } from "svelte";

  import type { QvPluralConfiguration } from "#lib/api/qv-plural-management.js";
  import * as m from "#lib/paraglide/messages.js";
  import { getTextDirection } from "#lib/paraglide/runtime.js";
  import { rankingOptionNameLimit } from "$logic/agora/plural-voting.js";
  import { getEditorRegistration } from "$state/agora/editor-navigation.js";
  import Button from "$ui/shared/button.svelte";
  import Dialog from "$ui/shared/dialog.svelte";
  import Field from "$ui/shared/field.svelte";
  import Select from "$ui/shared/select.svelte";
  import SettingRow from "$ui/shared/setting-row.svelte";

  import CloseActivityRows from "./close-activity-rows.svelte";
  import { createCloseActivitySelection } from "./close-activity-selection.svelte.js";
  import PrioritizationHelp from "./prioritization-help.svelte";
  import {
    qvPluralCloseOffers,
    type QvPluralDraft,
    qvPluralDuplicateSourceSet,
    type QvPluralSource,
    qvPluralSourceKey,
    qvPluralSourceLabels,
    rankingOptionLimit,
    rankingSourceLimit,
  } from "./qv-plural-draft.js";
  import QvPluralQuestion from "./qv-plural-question.svelte";
  import QvPluralSourcePicker from "./qv-plural-source-picker.svelte";

  let {
    configuration,
    draft,
    disabled,
    dirty,
    onchange,
    onsave,
    onsubmit,
  }: {
    configuration: QvPluralConfiguration;
    draft: QvPluralDraft;
    disabled: boolean;
    dirty: boolean;
    onchange: (draft: QvPluralDraft) => void;
    onsave: (closeMappingSlugIds: string[]) => void;
    onsubmit: () => void;
  } = $props();

  const uid = $props.id();
  const raw = "raw";
  const dir = $derived(getTextDirection());
  const defaults = $derived([
    { value: raw, label: m.plural_raw() },
    ...draft.choices.flatMap(({ optionId, label }) =>
      label.trim() ? [{ value: optionId, label: label.trim() }] : [],
    ),
  ]);
  const sourceKind = $derived(qvPluralSourceLabels());
  const sources = $derived(
    new Map(
      configuration.availableSources.map((entry) => [
        qvPluralSourceKey(entry.source),
        entry,
      ]),
    ),
  );
  const duplicate = $derived(
    qvPluralDuplicateSourceSet({ draft, configuration }),
  );
  const valid = $derived(
    duplicate === undefined &&
      draft.choices.every(
        ({ label, ...choice }) =>
          label.trim().length > 0 &&
          (choice.kind === "existing" ||
            (choice.sources.length > 0 &&
              choice.sources.length <= rankingSourceLimit &&
              choice.sources.every((source) =>
                sources.has(qvPluralSourceKey(source)),
              ))),
      ),
  );
  let addButton = $state<HTMLButtonElement | HTMLAnchorElement | null>(null);
  let saveButton = $state.raw<HTMLButtonElement | HTMLAnchorElement | null>(
    null,
  );
  const offers = $derived(qvPluralCloseOffers({ draft, configuration }));
  let review = $state(false);
  const selection = createCloseActivitySelection();
  const register = getEditorRegistration();
  function registerReview() {
    if (review)
      return register?.({
        needsDecision: () => true,
        requestClose: () => {
          review = false;
        },
      });
  }
  $effect(registerReview);

  function updateChoice(next: QvPluralDraft["choices"][number]) {
    onchange({
      ...draft,
      choices: draft.choices.map((choice) =>
        choice.optionId === next.optionId ? next : choice,
      ),
    });
  }

  async function addRanking() {
    const optionId = crypto.randomUUID();
    onchange({
      ...draft,
      choices: [
        ...draft.choices,
        { kind: "new", optionId, label: "", sources: [] },
      ],
    });
    await tick();
    document.getElementById(`${uid}-${optionId}`)?.focus();
  }

  async function removeRanking(optionId: string) {
    const position = draft.choices.findIndex(
      (choice) => choice.optionId === optionId,
    );
    const choices = draft.choices.filter(
      (choice) => choice.optionId !== optionId,
    );
    onchange({
      ...draft,
      choices,
      defaultOptionId:
        draft.defaultOptionId === optionId ? undefined : draft.defaultOptionId,
    });
    await tick();
    const next = choices.at(position) ?? choices.at(-1);
    if (next) document.getElementById(`${uid}-${next.optionId}`)?.focus();
    else addButton?.focus();
  }
</script>

<div class="grid min-w-0 gap-4">
  <div class="justify-self-start">
    <PrioritizationHelp topic="plural" audience="facilitator" />
  </div>
  <SettingRow
    title={m.plural_voting()}
    description={draft.enabled ? undefined : m.plural_raw()}
    icon="qv"
    {disabled}
    bind:checked={
      () => draft.enabled,
      (enabled: boolean) => {
        onchange({ ...draft, enabled });
      }
    }
  />
  <Select
    type="single"
    variant="field"
    {dir}
    {disabled}
    items={defaults}
    label={m.plural_default()}
    placeholder={m.plural_raw()}
    value={draft.defaultOptionId ?? raw}
    onValueChange={(value: string | undefined) => {
      onchange({
        ...draft,
        defaultOptionId: value === raw ? undefined : value,
      });
    }}
  />
  {#each draft.choices as choice (choice.optionId)}
    <div class="grid min-w-0 gap-3 rounded-xl border border-sky-lighter p-3">
      <Field
        label={m.plural_option_name()}
        inputProps={{
          id: `${uid}-${choice.optionId}`,
          maxlength: rankingOptionNameLimit,
          required: true,
          dir: "auto",
          disabled,
        }}
        bind:value={
          () => choice.label,
          (label: string) => {
            updateChoice({ ...choice, label });
          }
        }
      />
      {#if choice.kind === "new"}
        <QvPluralSourcePicker
          {sources}
          {disabled}
          selected={choice.sources}
          onchange={(sources: QvPluralSource[]) => {
            updateChoice({ ...choice, sources });
          }}
        />
      {:else}
        {@const savedSources =
          configuration.choices.find(
            (saved) => saved.optionId === choice.optionId,
          )?.sources ?? []}
        <div class="grid gap-1 text-sm">
          <p class="font-semibold">{m.plural_sources()}</p>
          <ul class="grid gap-1">
            {#each savedSources as source, position (source.kind === "unavailable" ? position : qvPluralSourceKey(source))}
              {@const item =
                source.kind === "unavailable"
                  ? undefined
                  : sources.get(qvPluralSourceKey(source))}
              <li class="wrap-anywhere">
                {#if item}
                  <p><bdi>{item.label}</bdi></p>
                  <p class="text-ink-light">{sourceKind[item.source.kind]}</p>
                  {#if item.question}
                    <QvPluralQuestion question={item.question} compact />
                  {/if}
                {:else}
                  {m.plural_source_unavailable()}
                {/if}
              </li>
            {:else}
              <li>{m.plural_source_unavailable()}</li>
            {/each}
          </ul>
          <p class="text-ink-light">{m.plural_saved_sources_fixed()}</p>
        </div>
      {/if}
      <Button
        class="justify-self-start"
        size="control"
        variant="quiet"
        {disabled}
        aria-label={m.selector_remove_selection({
          name: choice.label.trim() || m.plural_option_name(),
        })}
        onclick={() => void removeRanking(choice.optionId)}
        >{m.org_remove()}</Button
      >
    </div>
  {/each}
  {#if configuration.availableSources.length === 0}
    <p class="text-sm text-ink-light">{m.plural_no_sources()}</p>
  {/if}
  {#if duplicate !== undefined}
    <p role="status">{m.plural_source_conflict({ name: duplicate })}</p>
  {/if}
  <div class="flex flex-wrap gap-2">
    <Button
      bind:ref={addButton}
      variant="neutral"
      size="control"
      disabled={disabled ||
        draft.choices.length >= rankingOptionLimit ||
        sources.size === 0}
      onclick={() => void addRanking()}>{m.plural_add()}</Button
    >
    <Button
      bind:ref={saveButton}
      variant="neutral"
      size="control"
      disabled={disabled || !dirty || !valid}
      onclick={() => {
        if (!offers.length) {
          onsave([]);
          return;
        }
        selection.reset(offers.map(({ id }) => id));
        review = true;
      }}>{m.project_workspace_settings_save()}</Button
    >
    <Button
      variant="solid"
      size="control"
      disabled={disabled ||
        dirty ||
        !configuration.canSubmit ||
        configuration.batchStatus === "queued"}
      onclick={onsubmit}>{m.plural_calculate()}</Button
    >
  </div>
</div>

<Dialog
  internal
  bind:open={review}
  headingRole="confirmation"
  title={m.activity_edit_review_title()}
  closeLabel={m.workspace_dialog_close()}
  {dir}
  contentProps={{
    onCloseAutoFocus: (event: Event) => {
      if (saveButton?.isConnected && !disabled) {
        event.preventDefault();
        saveButton.focus({ preventScroll: true });
      }
    },
  }}
>
  {#if review && disabled}
    <p role="status">{m.plural_configuration_refresh()}</p>
  {:else if review}
    <div class="grid min-w-0 gap-2 wrap-anywhere">
      <h3 class="font-semibold">{m.plural_voting()}</h3>
      <ul class="list-disc ps-5">
        {#each draft.choices as choice (choice.optionId)}
          <li><bdi>{choice.label.trim()}</bdi></li>
        {/each}
      </ul>
      <fieldset class="grid min-w-0 gap-2">
        <legend class="mb-2 font-semibold">{m.project_detail_polis()}</legend>
        <CloseActivityRows sources={offers} {selection} />
      </fieldset>
    </div>
  {/if}
  {#snippet footer()}
    <Button variant="neutral" onclick={() => (review = false)}
      >{m.project_create_cancel()}</Button
    >
    <Button
      variant="solid"
      disabled={disabled || !valid || !dirty}
      onclick={() => {
        review = false;
        onsave(selection.ids(offers));
      }}>{m.project_workspace_settings_save()}</Button
    >
  {/snippet}
</Dialog>
