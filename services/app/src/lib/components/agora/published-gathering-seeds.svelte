<script lang="ts">
  import { createQuery } from "@tanstack/svelte-query";

  import {
    type ManagedGatheringResponse,
    managedGatheringResponsesOptions,
    type PublishedGatheringSetup,
  } from "#lib/api/published-gathering.js";
  import { isTransientReadFailure } from "#lib/api/safe-read-retry.js";
  import * as m from "#lib/paraglide/messages.js";
  import { getTextDirection } from "#lib/paraglide/runtime.js";
  import { getDisplayLocale } from "$components/shared/display-language-navigation.js";
  import { getGatheringResponseFields } from "$logic/agora/gathering-format.js";
  import GatheringAnswerList from "$ui/agora/gathering-answer-list.svelte";
  import Button from "$ui/shared/button.svelte";
  import Field from "$ui/shared/field.svelte";
  import Skeleton from "$ui/shared/skeleton.svelte";

  import { createGatheringAnswerParser } from "../../../../../shared/src/gathering.js";
  import { generateRandomSlugId } from "../../../../../shared/src/slugId.js";
  import EditorDialog from "./editor-dialog.svelte";
  import { getProjectManagementSession } from "./project-management-session.js";
  import {
    equalAnswers,
    type GatheringSeedEdit,
    seedEditLimit,
  } from "./published-gathering-review.js";

  let {
    conversationSlugId,
    setup,
    staged,
    disabled,
    open = $bindable(),
    onstage,
    onundo,
  }: {
    conversationSlugId: string;
    setup: PublishedGatheringSetup;
    staged: readonly GatheringSeedEdit[];
    disabled: boolean;
    open: boolean;
    onstage: (edit: GatheringSeedEdit) => void;
    onundo: (responseSlugId: string) => void;
  } = $props();
  const session = getProjectManagementSession();
  let cursors = $state<string[]>([]);
  const query = createQuery(() =>
    managedGatheringResponsesOptions({
      client: session.client,
      getUserId: () => session.userId,
      conversationSlugId,
      locale: getDisplayLocale(),
      onSessionError: session.reportSessionError,
      view: "seeds",
      beforeResponseSlugId: cursors.at(-1),
    }),
  );
  const rows = $derived(
    query.data &&
      !("kind" in query.data) &&
      (!query.isError || isTransientReadFailure(query.error))
      ? query.data
      : undefined,
  );
  const byId = $derived(
    new Map(staged.map((row) => [row.responseSlugId, row])),
  );
  const full = $derived(staged.length >= seedEditLimit);
  const closed = $derived(setup.isClosed || rows?.isClosed === true);
  const locked = $derived(disabled || !rows);
  type Answers = ManagedGatheringResponse["answers"];
  interface Row {
    responseSlugId: string;
    original: GatheringSeedEdit["original"];
    answers: Answers;
  }
  let edit = $state.raw<Row & { remove: boolean }>();
  let opener: HTMLElement | undefined;
  const headingId = $props.id();
  let answers = $state<Record<string, string>>({});
  let invalid = $state(false);
  const dirty = $derived(
    !!edit &&
      !edit.remove &&
      setup.responseFormat.some(
        ({ fieldId }) =>
          (answers[fieldId] ?? "") !==
          (edit?.answers.find((a) => a.fieldId === fieldId)?.value ?? ""),
      ),
  );
  function show({
    row,
    remove = false,
    trigger,
  }: {
    row: Row;
    remove?: boolean;
    trigger: EventTarget | null;
  }) {
    if (locked || (closed && !remove)) return;
    opener = trigger instanceof HTMLElement ? trigger : undefined;
    edit = { ...row, remove };
    answers = Object.fromEntries(
      row.answers.map(({ fieldId, value }) => [fieldId, value]),
    );
    invalid = false;
    open = true;
  }
  function done() {
    if (!edit || locked || (closed && !edit.remove)) return;
    const { original, responseSlugId } = edit;
    if (edit.remove) {
      if (original) onstage({ original, responseSlugId, answers: undefined });
      else onundo(responseSlugId);
    } else {
      const parse = createGatheringAnswerParser(setup.responseFormat);
      let parsed: Answers;
      try {
        parsed = parse(
          setup.responseFormat.map(({ fieldId }) => ({
            fieldId,
            value: answers[fieldId] ?? "",
          })),
        );
      } catch {
        invalid = true;
        return;
      }
      if (
        original &&
        equalAnswers({ left: parse(original.answers), right: parsed })
      )
        onundo(responseSlugId);
      else if (original) onstage({ responseSlugId, original, answers: parsed });
      else onstage({ responseSlugId, answers: parsed });
    }
    open = false;
  }
</script>

<section class="grid gap-3">
  <h2 id={headingId} tabindex="-1" class="text-title-sm font-semibold"
    >{m.authoring_responses()}</h2
  >
  {#if query.isError || (query.data && "kind" in query.data)}
    <p role="status">{m.project_create_workspace_error()}</p>
    <Button
      class="justify-self-start"
      variant="neutral"
      onclick={() => {
        if (cursors.length) cursors = [];
        else void query.refetch();
      }}>{m.project_create_retry()}</Button
    >
  {/if}
  {#if rows}
    {#if !closed}
      <Button
        class="justify-self-start"
        variant="neutral"
        aria-haspopup="dialog"
        disabled={locked || full}
        onclick={(event: MouseEvent) => {
          show({
            row: {
              responseSlugId: generateRandomSlugId(6),
              original: undefined,
              answers: [],
            },
            trigger: event.currentTarget,
          });
        }}>{m.authoring_add_response()}</Button
      >
    {/if}
    {#each staged as change (change.responseSlugId)}
      {#if !change.original}
        {@render card({
          responseSlugId: change.responseSlugId,
          answers: change.answers,
          original: undefined,
        })}
      {/if}
    {/each}
    {#each rows.responses as response (response.responseSlugId)}
      {@const stagedRow = byId.get(response.responseSlugId)}
      {#if !stagedRow || stagedRow.answers}
        {@render card({
          responseSlugId: response.responseSlugId,
          answers: stagedRow?.answers ?? response.answers,
          original: stagedRow?.original ?? response,
        })}
      {:else}
        <div class="flex flex-wrap items-center gap-2">
          <span>{m.gathering_seed_remove()}</span>
          <Button
            variant="quiet"
            disabled={locked}
            onclick={() => {
              onundo(response.responseSlugId);
            }}>{m.published_activity_review_undo()}</Button
          >
        </div>
      {/if}
    {/each}
    <div class="flex gap-2">
      {#if cursors.length}
        <Button
          variant="neutral"
          disabled={locked}
          onclick={() => {
            cursors = cursors.slice(0, -1);
          }}>{m.authoring_previous()}</Button
        >
      {/if}
      {#if rows.nextCursor}
        {@const next = rows.nextCursor}
        <Button
          variant="neutral"
          disabled={locked}
          onclick={() => {
            cursors = [...cursors, next];
          }}>{m.authoring_next()}</Button
        >
      {/if}
    </div>
  {:else if query.isPending}
    <Skeleton class="h-24 w-full rounded-xl" />
  {/if}
</section>

{#snippet card(row: Row)}
  {@const blocked = locked || (full && !byId.has(row.responseSlugId))}
  <article class="grid gap-3 rounded-xl border border-sky-lighter p-4">
    <GatheringAnswerList
      fields={getGatheringResponseFields({
        responseFormat: setup.responseFormat,
        answers: row.answers,
      })}
    />
    <div class="flex flex-wrap gap-2">
      {#if !closed}
        <Button
          variant="quiet"
          aria-haspopup="dialog"
          disabled={blocked}
          onclick={(event: MouseEvent) => {
            show({ row, trigger: event.currentTarget });
          }}>{m.authoring_edit_response()}</Button
        >
      {/if}
      <Button
        variant="quiet"
        aria-haspopup="dialog"
        disabled={blocked}
        onclick={(event: MouseEvent) => {
          show({ row, remove: true, trigger: event.currentTarget });
        }}>{m.gathering_seed_remove()}</Button
      >
    </div>
  </article>
{/snippet}

{#if edit && rows}
  <EditorDialog
    bind:open
    {dirty}
    dir={getTextDirection()}
    contentProps={{
      onCloseAutoFocus(event: Event) {
        event.preventDefault();
        if (opener?.isConnected && !opener.matches(":disabled"))
          opener.focus({ preventScroll: true });
        else document.getElementById(headingId)?.focus();
      },
    }}
    title={edit.remove
      ? m.gathering_seed_remove()
      : edit.original
        ? m.authoring_edit_response()
        : m.authoring_add_response()}
    closeLabel={m.workspace_dialog_close()}
  >
    {#if edit.remove}
      <GatheringAnswerList
        fields={getGatheringResponseFields({
          responseFormat: setup.responseFormat,
          answers: edit.answers,
        })}
      />
    {:else}
      {#each setup.responseFormat as field (field.fieldId)}
        <Field
          label={field.label}
          multiline
          bind:value={
            () => answers[field.fieldId] ?? "",
            (value: string) => {
              answers[field.fieldId] = value;
              invalid = false;
            }
          }
          readonly={locked || closed}
          textareaProps={{ required: field.required }}
        />
      {/each}
      {#if invalid || closed}
        <p role="status"
          >{closed
            ? m.participant_activity_closed()
            : m.authoring_check_content()}</p
        >
      {/if}
    {/if}
    {#snippet footer(close: () => void)}
      <Button variant="neutral" onclick={close}
        >{m.project_create_cancel()}</Button
      >
      <Button
        variant="solid"
        disabled={locked || (closed && !edit?.remove)}
        onclick={done}>{m.authoring_done()}</Button
      >
    {/snippet}
  </EditorDialog>
{/if}
