<script lang="ts">
  import { type Snippet, tick } from "svelte";

  import * as m from "#lib/paraglide/messages.js";
  import {
    type RankingConfig,
    rankingOptionNameLimit,
    type RankingSource,
    type RankingSourceCatalog,
    type RankingSourceChoice,
    rankingSourceChoices,
    rankingSourceIdentity,
    rankingSourceKey,
    rankingSourceSetKey,
    rawRankingConfig,
  } from "$logic/agora/plural-voting.js";
  import { formatExactAmount } from "$logic/shared/format-amount.js";
  import ConversationBadge from "$ui/agora/conversation-badge.svelte";
  import Button from "$ui/shared/button.svelte";
  import ContextualHelpButton from "$ui/shared/contextual-help-button.svelte";
  import DefaultStar from "$ui/shared/default-star.svelte";
  import Dialog from "$ui/shared/dialog.svelte";
  import DialogBackButton from "$ui/shared/dialog-back-button.svelte";
  import Field from "$ui/shared/field.svelte";
  import FieldLabel from "$ui/shared/field-label.svelte";
  import Icon from "$ui/shared/icon.svelte";
  import SettingRow from "$ui/shared/setting-row.svelte";

  import PluralVotingHelpContent from "./plural-voting-help-content.svelte";
  import PluralVotingSources from "./plural-voting-sources.svelte";
  import PrioritizationHelp from "./prioritization-help.svelte";

  type RankingOption = RankingConfig["options"][number];
  let {
    heading,
    config,
    projectSurvey,
    activitySurvey,
    projectSources,
    linkedSourceId,
    disabled,
    dir,
    onchange,
    saveConfirmation,
  }: RankingSourceCatalog & {
    heading: "h2" | "h3";
    config: RankingConfig | undefined;
    linkedSourceId: string | undefined;
    disabled: boolean;
    dir: "ltr" | "rtl";
    onchange: (next: RankingConfig) => boolean | Promise<boolean | undefined>;
    saveConfirmation?: Snippet;
  } = $props();
  const id = $props.id();
  const saved = $derived(config ?? rawRankingConfig());
  const choices = $derived(
    rankingSourceChoices({
      projectSurvey,
      activitySurvey,
      projectSources,
      linkedSourceId,
    }),
  );
  const choicesByScope = $derived.by(() => {
    const catalog: Record<RankingSource["kind"], RankingSourceChoice[]> = {
      projectSurvey: [],
      activitySurvey: [],
      mapping: [],
      linkedMappingSurvey: [],
    };
    for (const choice of choices) catalog[choice.source.kind].push(choice);
    return catalog;
  });
  const choiceByKey = $derived(
    new Map(choices.map((choice) => [rankingSourceKey(choice.source), choice])),
  );
  const linkedMapping = $derived(
    projectSources.find(
      (s) => s.id === linkedSourceId && s.conversationType === "polis",
    ),
  );
  const groups = $derived([
    {
      kind: "projectSurvey",
      summary: m.participant_survey_project_questions(),
      label: m.plural_project_questions(),
      count: projectSurvey?.questions.length ?? 0,
      empty: projectSurvey ? m.plural_no_questions() : m.plural_no_survey(),
    },
    {
      kind: "activitySurvey",
      summary: m.plural_this_survey(),
      label: m.plural_this_survey(),
      count: activitySurvey?.questions.length ?? 0,
      empty: activitySurvey ? m.plural_no_questions() : m.plural_no_survey(),
    },
    ...(linkedMapping ||
    saved.options.some((o) =>
      o.sources.some((s) => s.kind === "linkedMappingSurvey"),
    )
      ? [
          {
            kind: "linkedMappingSurvey" as const,
            summary: m.plural_linked_survey(),
            label: m.plural_linked_survey(),
            count: linkedMapping?.activitySurvey?.questions.length ?? 0,
            empty: linkedMapping?.activitySurvey
              ? m.plural_no_questions()
              : m.plural_no_survey(),
          },
        ]
      : []),
    {
      kind: "mapping",
      summary: m.plural_opinion_groups(),
      label: m.plural_opinion_groups(),
      count: choicesByScope.mapping.length,
      empty: m.plural_no_mappings(),
    },
  ] as const);
  const defaults = $derived([
    { id: "raw", label: m.plural_raw() },
    ...saved.options,
  ]);

  let open = $state(false);
  let step = $state<RankingSource["kind"] | "help">();
  const active = $derived(groups.find((group) => group.kind === step));
  let openingOption = $state.raw<RankingOption>();
  const editingId = $derived(openingOption?.id);
  let name = $state("");
  let makeDefault = $state(false);
  let selected = $state.raw<RankingSource[]>([]);
  const selectedKeys = $derived.by(() => {
    const keys = {
      projectSurvey: new Set<string>(),
      activitySurvey: new Set<string>(),
      mapping: new Set<string>(),
      linkedMappingSurvey: new Set<string>(),
    };
    for (const source of selected)
      keys[source.kind].add(rankingSourceKey(source));
    return keys;
  });
  type SurveyKind = Exclude<RankingSource["kind"], "mapping">;
  // An empty selection can mean “cleared”, not just “not added yet”.
  let addedSurveys = $state.raw<readonly SurveyKind[]>([]);
  let attempted = $state(false);
  let saveFailed = $state(false);
  let opener: HTMLElement | null = null;
  let toggle: HTMLButtonElement | null = $state(null);
  const duplicate = $derived(
    defaults.some(
      ({ id, label }) =>
        id !== editingId && label.toLowerCase() === name.trim().toLowerCase(),
    ),
  );
  const otherSourceSets = $derived(
    new Map(
      saved.options
        .filter((option) => option.id !== editingId)
        .map((option) => [rankingSourceSetKey(option.sources), option]),
    ),
  );
  const conflict = $derived(otherSourceSets.get(rankingSourceSetKey(selected)));
  // Keep saved sources that are no longer available until explicitly unchecked.
  const unavailable = $derived(
    openingOption?.sources.filter(
      (source) => !choiceByKey.has(rankingSourceKey(source)),
    ) ?? [],
  );
  const skipsSelectedSource = $derived(
    selected.some((source) => {
      const choice = choiceByKey.get(rankingSourceKey(source));
      return !choice || choice.noMappingGroups;
    }),
  );
  function setSurveyQuestions({
    kind,
    checked,
  }: {
    kind: SurveyKind;
    checked: boolean;
  }) {
    if (!checked) {
      selected = selected.filter((source) => source.kind !== kind);
      return;
    }
    const questions = choicesByScope[kind].map(({ source }) => source);
    const replaced = new Set(questions.map(rankingSourceIdentity));
    selected = [
      ...selected.filter(
        (source) => !replaced.has(rankingSourceIdentity(source)),
      ),
      ...questions,
    ];
  }
  async function browse(kind: RankingSource["kind"] | "help") {
    if (kind !== "help" && kind !== "mapping" && !addedSurveys.includes(kind)) {
      setSurveyQuestions({ kind, checked: true });
      addedSurveys = [...addedSurveys, kind];
    }
    step = kind;
    await tick();
    document
      .getElementById(id + "-dialog")
      ?.querySelector("[data-dialog-scroll-body]")
      ?.scrollTo({ top: 0 });
    document
      .getElementById(`${id}-${kind === "help" ? "help-back" : "search"}`)
      ?.focus({ preventScroll: true });
  }
  async function back() {
    const previous = step;
    step = undefined;
    await tick();
    document.getElementById(`${id}-${previous}`)?.focus();
  }
  function start(target: {
    option?: RankingOption;
    opener: EventTarget | null;
  }) {
    if (disabled) return;
    opener = target.opener instanceof HTMLElement ? target.opener : null;
    openingOption = $state.snapshot(target.option);
    step = undefined;
    name = openingOption?.label ?? "";
    makeDefault = !openingOption || openingOption.id === saved.defaultOptionId;
    selected = [...(openingOption?.sources ?? [])];
    // Visiting an empty scope while editing must not silently add sources.
    addedSurveys = openingOption
      ? ["projectSurvey", "activitySurvey", "linkedMappingSurvey"]
      : [];
    attempted = false;
    saveFailed = false;
    open = true;
  }
  function setChecked({
    source,
    checked,
  }: {
    source: RankingSource;
    checked: boolean;
  }) {
    // Uncheck this exact saved version; checking replaces any older versions.
    const key = checked ? rankingSourceIdentity : rankingSourceKey;
    const identity = key(source);
    const others = selected.filter((item) => key(item) !== identity);
    selected = checked ? [...others, source] : others;
  }
  async function save(event: SubmitEvent) {
    event.preventDefault();
    event.stopPropagation();
    if (disabled) return;
    attempted = true;
    if (!name.trim() || duplicate) {
      document.getElementById(`${id}-name`)?.focus();
      return;
    }
    if (!selected.length || conflict) {
      document.getElementById(`${id}-sources`)?.focus();
      return;
    }
    // Merge unrelated option edits, but never silently overwrite or revive
    // an option that changed while this draft was open.
    if (
      openingOption &&
      JSON.stringify(saved.options.find((item) => item.id === editingId)) !==
        JSON.stringify(openingOption)
    ) {
      saveFailed = true;
      return;
    }
    const option = {
      id: editingId ?? crypto.randomUUID(),
      label: name.trim(),
      sources: [...selected],
    };
    const result = await onchange({
      enabled: saved.enabled,
      defaultOptionId: makeDefault
        ? option.id
        : saved.defaultOptionId === option.id
          ? "raw"
          : saved.defaultOptionId,
      options: editingId
        ? saved.options.map((item) => (item.id === editingId ? option : item))
        : [...saved.options, option],
    });
    saveFailed = result === false;
    if (result) open = false;
  }
  async function remove(optionId: string) {
    const position = defaults.findIndex((option) => option.id === optionId);
    if (
      !(await onchange({
        enabled: saved.enabled,
        defaultOptionId:
          saved.defaultOptionId === optionId ? "raw" : saved.defaultOptionId,
        options: saved.options.filter((option) => option.id !== optionId),
      }))
    )
      return;
    await tick();
    const next = defaults.at(position) ?? defaults.at(position - 1);
    if (next) document.getElementById(`${id}-default-${next.id}`)?.focus();
  }
</script>

<div class="grid min-w-0 gap-3">
  <header class="flex flex-wrap items-center gap-x-3 gap-y-1">
    <svelte:element
      this={heading}
      class={heading === "h2"
        ? "text-title-sm font-semibold"
        : "text-base font-semibold"}>{m.plural_voting()}</svelte:element
    >
    <div class="max-w-full">
      <PrioritizationHelp topic="plural" audience="facilitator" />
    </div>
  </header>
  <SettingRow
    title={m.plural_voting()}
    description={saved.enabled ? undefined : m.plural_raw()}
    icon="qv"
    {disabled}
    bind:ref={toggle}
    bind:checked={
      () => saved.enabled,
      (enabled: boolean) => {
        void onchange({ ...saved, enabled });
      }
    }
  />
  {#if saved.enabled}
    <ul aria-label={m.plural_default()} class="divide-y divide-sky-lighter">
      {#each defaults as option (option.id)}
        {@const current = saved.defaultOptionId === option.id}
        {@const label = `${current ? m.plural_default() : m.plural_make_default()}: ${option.label}`}
        <li class="flex flex-wrap items-center gap-2 py-1">
          <Button
            id={`${id}-default-${option.id}`}
            variant="quiet"
            size="icon"
            class="size-11"
            aria-label={label}
            title={label}
            aria-pressed={current}
            {disabled}
            onclick={() => {
              if (!current)
                void onchange({ ...saved, defaultOptionId: option.id });
            }}><DefaultStar active={current} /></Button
          >
          <strong class="min-w-0 flex-1 wrap-anywhere" dir="auto"
            >{option.label}</strong
          >
          {#if "sources" in option}
            <Button
              size="control"
              variant="quiet"
              {disabled}
              aria-label={`${m.plural_edit()}: ${option.label}`}
              onclick={(event: MouseEvent) => {
                start({ option, opener: event.currentTarget });
              }}>{m.plural_edit()}</Button
            >
            <Button
              size="control"
              variant="quiet"
              {disabled}
              aria-label={m.selector_remove_selection({ name: option.label })}
              onclick={() => {
                void remove(option.id);
              }}>{m.org_remove()}</Button
            >
          {/if}
        </li>
      {/each}
    </ul>
    <Button
      class="justify-self-start"
      variant="neutral"
      size="control"
      {disabled}
      onclick={(event: MouseEvent) => {
        start({ opener: event.currentTarget });
      }}>{m.plural_add()}</Button
    >{/if}
</div>

{#if !open}{@render saveConfirmation?.()}{/if}
<Dialog
  bind:open={
    () => open,
    (next: boolean) => {
      // Closing the help page (including the header X) returns to its draft.
      if (!next && step === "help") void back();
      else open = next;
    }
  }
  {dir}
  variant="reader"
  title={step === "help"
    ? m.plural_voting()
    : (active?.label ?? (editingId ? m.plural_edit() : m.plural_add()))}
  closeLabel={m.workspace_dialog_close()}
  contentProps={{
    id: `${id}-dialog`,
    class:
      "data-nested-open:invisible [@media(max-height:32rem)]:h-[calc(100dvh-2rem)] [@media(max-height:32rem)]:py-3 [@media(max-height:32rem)]:[&>footer]:mt-2 [@media(max-height:32rem)]:[&>footer]:pt-2",
    onEscapeKeydown(event: KeyboardEvent) {
      if (step) {
        event.preventDefault();
        void back();
      }
    },
    onOpenAutoFocus(event: Event) {
      event.preventDefault();
      document.getElementById(`${id}-name`)?.focus({ preventScroll: true });
    },
    onCloseAutoFocus(event: Event) {
      const target = opener?.isConnected ? opener : toggle;
      if (target?.isConnected) {
        event.preventDefault();
        target.focus();
      }
    },
  }}
>
  {#if open}{@render saveConfirmation?.()}{/if}
  {#snippet backAction()}
    {#if step === "help"}
      <DialogBackButton
        id={`${id}-help-back`}
        iconOnly
        label={m.plural_back_to_ranking()}
        onclick={() => {
          void back();
        }}
      />
    {/if}
  {/snippet}
  {#if step === "help"}
    <PluralVotingHelpContent audience="facilitator" allowExternalLinks />
  {:else if active}
    {#if step === "linkedMappingSurvey" && linkedMapping}<p
        class="text-sm wrap-anywhere text-ink-light"
        ><bdi>{linkedMapping.title}</bdi></p
      >{/if}
    <PluralVotingSources
      {id}
      scope={active.kind}
      empty={active.empty}
      survey={step === "projectSurvey"
        ? projectSurvey
        : step === "activitySurvey"
          ? activitySurvey
          : step === "linkedMappingSurvey"
            ? linkedMapping?.activitySurvey
            : undefined}
      choices={choicesByScope[active.kind]}
      selectedKeys={selectedKeys[active.kind]}
      {unavailable}
      {linkedSourceId}
      conflict={conflict?.label}
      {disabled}
      onchange={setChecked}
      onbulk={setSurveyQuestions}
    />
  {:else}
    <form {id} onsubmit={save} class="mt-4 grid min-w-0 gap-5 p-1">
      <Field
        label={m.plural_option_name()}
        bind:value={name}
        readonly={disabled}
        error={attempted && duplicate ? m.plural_duplicate_name() : undefined}
        inputProps={{
          id: `${id}-name`,
          required: true,
          pattern: ".*\\S.*",
          maxlength: rankingOptionNameLimit,
        }}
      />
      <fieldset
        id={`${id}-sources`}
        tabindex="-1"
        aria-describedby={`${id}-minimum ${id}-conflict`}
        class="grid min-w-0 gap-2"
      >
        <legend
          ><FieldLabel text={m.plural_sources()} size="base" required /></legend
        >
        <div class="flex flex-wrap items-center justify-between gap-x-2">
          <p
            id={`${id}-minimum`}
            class={attempted && !selected.length
              ? "text-sm text-red-darkest"
              : "text-sm text-ink-light"}>{m.plural_source_minimum()}</p
          >
          <ContextualHelpButton
            id={`${id}-help`}
            topic={m.plural_voting()}
            onclick={() => {
              void browse("help");
            }}
          />
        </div>
        <div
          class="
            divide-y divide-sky-lighter overflow-hidden rounded-lg border
            border-sky-lighter bg-sky-white
          "
        >
          {#each groups as group (group.kind)}
            {@const count = selectedKeys[group.kind].size}
            {@const available =
              group.count > 0 ||
              unavailable.some((item) => item.kind === group.kind)}
            <Button
              id={`${id}-${group.kind}`}
              variant="unstyled"
              disabled={disabled || !available}
              class="
                flex min-h-12 w-full min-w-0 items-center gap-2 px-3 py-2
                text-start
                hover:bg-sky-lightest
                focus-visible:outline-2 focus-visible:-outline-offset-2
                focus-visible:outline-primary-base
              "
              aria-label={group.summary}
              aria-describedby={`${id}-${group.kind}-count`}
              onclick={() => {
                void browse(group.kind);
              }}
            >
              {#if group.kind === "mapping"}<ConversationBadge
                  kind="polis"
                  variant="icon"
                />{:else}<Icon name="list" size={18} />{/if}
              <span class="min-w-0 flex-1 font-medium wrap-anywhere"
                >{group.summary}{#if group.kind === "linkedMappingSurvey" && linkedMapping}<bdi
                    class="block text-xs font-normal text-ink-light"
                    >{linkedMapping.title}</bdi
                  >{/if}</span
              >
              <span
                id={`${id}-${group.kind}-count`}
                class="
                  max-w-[48%] text-end text-xs wrap-anywhere text-ink-light
                "
                >{group.kind !== "mapping" &&
                !addedSurveys.includes(group.kind) &&
                choicesByScope[group.kind].length > 0
                  ? m.plural_add_survey_questions()
                  : available
                    ? m.selector_selected_count({
                        count: formatExactAmount(count),
                      })
                    : group.empty}</span
              >
              {#if available}<Icon name="chevronForward" size={16} />{/if}
            </Button>
          {/each}
        </div>
        <div
          role="status"
          id={`${id}-conflict`}
          class="
            text-sm text-red-darkest
            empty:hidden
          "
          >{#if conflict}{m.plural_source_conflict({
              name: conflict.label,
            })}{/if}</div
        >
        {#if !choices.length}<p class="text-sm">{m.plural_no_sources()}</p>{/if}
        {#if skipsSelectedSource}<p class="text-sm text-ink-light"
            >{m.plural_source_skipped()}</p
          >{/if}
        {#if selected.length > 1}<p class="text-sm text-ink-light"
            >{m.plural_redundant()}</p
          >{/if}
      </fieldset>
      {#if saveFailed}<p role="alert" class="text-sm text-red-darkest"
          >{m.authoring_action_failed()}</p
        >{/if}
    </form>
  {/if}
  {#snippet footer()}
    {#if step === "help"}
      <Button
        size="control"
        variant="solid"
        onclick={() => {
          void back();
        }}>{m.help_dialog_done()}</Button
      >
    {:else if active}
      <Button
        size="control"
        variant="solid"
        onclick={() => {
          void back();
        }}><Icon name="back" size={16} />{m.plural_back_to_ranking()}</Button
      >
    {:else}
      <div
        class="
          flex w-full min-w-0 flex-wrap items-center justify-between gap-x-3
          gap-y-1
        "
      >
        <Button
          variant="quiet"
          size="control"
          class="min-h-11 gap-2 px-2 text-start"
          aria-pressed={makeDefault}
          {disabled}
          onclick={() => (makeDefault = !makeDefault)}
          ><DefaultStar active={makeDefault} />{m.plural_make_default()}</Button
        >
        <div class="ms-auto flex max-w-full min-w-0 items-center gap-2">
          <Button
            size="control"
            variant="neutral"
            onclick={() => (open = false)}>{m.project_create_cancel()}</Button
          >
          <Button size="control" type="submit" form={id} {disabled}
            >{editingId
              ? m.conversation_settings_save()
              : m.plural_add()}</Button
          >
        </div>
      </div>
    {/if}
  {/snippet}
</Dialog>
