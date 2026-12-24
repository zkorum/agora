<script lang="ts">
  import {
    createQuery,
    skipToken,
    useQueryClient,
  } from "@tanstack/svelte-query";
  import { onDestroy, tick } from "svelte";

  import { refreshActiveSession } from "#lib/api/active-session.js";
  import { apiLanguageHeaders } from "#lib/api/create-api-client.js";
  import {
    type GatheringDraft,
    type GatheringOutcome as Outcome,
    ownGatheringResponseOptions,
  } from "#lib/api/gathering-participant-read.js";
  import {
    postApiV1ConversationParticipantGatheringRead,
    postApiV1ConversationParticipantGatheringSave,
    postApiV1ConversationSubmissionChange,
    postApiV1ConversationSubmissionRead,
    postApiV1ConversationSubmissionSave,
    postApiV1GatheringResponsesDelete,
  } from "#lib/api/generated/sdk.gen.js";
  import type { PostApiV1ConversationParticipantGatheringReadResponse } from "#lib/api/generated/types.gen.js";
  import {
    forgetParticipationStatus,
    type ParticipationEntry,
  } from "#lib/api/participation-onboarding.js";
  import {
    isTransientReadFailure,
    safeReadRetry,
    showReadRetry,
  } from "#lib/api/safe-read-retry.js";
  import {
    boundedBallotRequest,
    confirmWrite,
  } from "#lib/api/write-recovery.js";
  import * as m from "#lib/paraglide/messages.js";
  import { getTextDirection, type Locale } from "#lib/paraglide/runtime.js";
  import { page } from "$app/state";
  import {
    gatheringAnswerLimits,
    type GatheringResponseFormat,
    getGatheringResponseFields,
  } from "$logic/agora/gathering-format.js";
  import { isEmbedRoute } from "$logic/agora/participant-paths.js";
  import {
    formatCharacterCount,
    formatExactAmount,
  } from "$logic/shared/format-amount.js";
  import { getGatheringDrafts } from "$state/agora/gathering-participant-drafts.js";
  import ActivitySkeleton from "$ui/agora/activity-skeleton.svelte";
  import ExpandableGatheringAnswers from "$ui/agora/expandable-gathering-answers.svelte";
  import ParticipationSubmitFooter from "$ui/agora/participation-submit-footer.svelte";
  import Button from "$ui/shared/button.svelte";
  import ConfirmationActions from "$ui/shared/confirmation-actions.svelte";
  import Dialog from "$ui/shared/dialog.svelte";
  import Disclosure from "$ui/shared/disclosure.svelte";
  import Field from "$ui/shared/field.svelte";
  import Icon from "$ui/shared/icon.svelte";
  import Panel from "$ui/shared/panel.svelte";
  import Popover from "$ui/shared/popover.svelte";
  import ReadRetry from "$ui/shared/read-retry.svelte";
  import { showSuccessToast } from "$ui/shared/toast.js";

  import { throwIfAborted } from "../../../../../shared/src/browser/abort.js";
  import { createGatheringAnswerParser } from "../../../../../shared/src/gathering.js";
  import { MAX_GATHERING_TEXT_LENGTH } from "../../../../../shared/src/gatheringLimits.js";
  import {
    countUnicodeCodePoints,
    isPostgresText,
  } from "../../../../../shared/src/shared.js";
  import { generateRandomSlugId } from "../../../../../shared/src/slugId.js";
  import { getParticipationAccess } from "./participation-access.js";
  import { getProjectManagementSession } from "./project-management-session.js";

  type State = PostApiV1ConversationParticipantGatheringReadResponse;
  let {
    formActive,
    conversationSlugId,
    viewerId,
    locale,
    entry,
    closed,
    approvalRequired,
    format,
    personal,
    awaitPersonal,
    retryPersonal,
    allowNewResponses,
    isAmendment,
    browseHref,
    refresh,
  }: {
    formActive: boolean;
    conversationSlugId: string;
    viewerId: string | undefined;
    locale: Locale;
    entry: ParticipationEntry | undefined;
    closed: boolean;
    approvalRequired: boolean;
    format: GatheringResponseFormat;
    personal: State | undefined;
    awaitPersonal: () => Promise<boolean>;
    retryPersonal: boolean;
    allowNewResponses: boolean;
    isAmendment: boolean;
    browseHref: string;
    refresh: (withdrawn?: boolean) => Promise<void>;
  } = $props();
  const session = getProjectManagementSession();
  const access = getParticipationAccess();
  const cache = useQueryClient();
  const lifetime = new AbortController();
  const { signal } = lifetime;
  onDestroy(() => {
    lifetime.abort();
  });
  const id = $props.id();
  const reviews = createQuery(() => {
    const client = session.client;
    const slug = conversationSlugId;
    return {
      queryKey: ["gathering-review", viewerId, slug],
      enabled: formActive && !!client && !!viewerId,
      // The review can finish while the form is still waiting for the
      // personal response and has only observed the review's status.
      notifyOnChangeProps: "all",
      queryFn:
        client && viewerId
          ? async ({ signal, queryKey }) => {
              try {
                const { data } = await postApiV1ConversationSubmissionRead({
                  client,
                  signal,
                  cache: "no-store",
                  throwOnError: true,
                  body: { conversationSlugId: slug, audience: "author" },
                });
                throwIfAborted(signal);
                return {
                  latest: data.submissions.at(0),
                  approvalRequired: data.approvalRequired,
                };
              } catch (error) {
                if (!signal.aborted) {
                  session.reportSessionError(error);
                  // A failed retry must not bring a denied receipt back.
                  if (!isTransientReadFailure(error))
                    cache.setQueryData(queryKey, null);
                }
                throw error;
              }
            }
          : skipToken,
      refetchInterval: (query) =>
        client && viewerId && query.state.status === "success" ? 15000 : false,
      ...safeReadRetry,
    };
  });
  const own = $derived(personal?.response);
  const review = $derived(reviews.data?.latest);
  const pending = $derived(review?.status === "pending" ? review : undefined);
  const rejected = $derived(
    review?.status === "rejected" &&
      review.body.kind === "gatheringResponse" &&
      review.body.sourceVersion === own?.sourceVersion,
  );
  const copied = $derived(
    !!own && own.baseline?.sourceVersion === own.sourceVersion,
  );
  const canStart = $derived(viewerId ? personal?.canStart : allowNewResponses);
  const sessionDrafts = getGatheringDrafts();
  function newEditor(owner: string | undefined) {
    const drafts = sessionDrafts.current;
    const saved = drafts.get(conversationSlugId);
    const state = $state<
      GatheringDraft & {
        busy: boolean;
        failed: boolean;
        restoreFocus: boolean;
        withdrawn: boolean;
      }
    >({
      editing: false,
      ...saved,
      busy: false,
      failed: false,
      restoreFocus: false,
      withdrawn: false,
    });
    function remember() {
      drafts.set(conversationSlugId, {
        submissionSlugId: state.submissionSlugId,
        pendingRevision: state.pendingRevision,
        values: state.values,
        editing: state.editing,
        uncertain: state.uncertain,
        responseSlugId: state.responseSlugId,
      });
    }
    return { owner, state, drafts, remember };
  }
  const editor = $derived(newEditor(viewerId));
  const form = $derived(editor.state);
  function changeAnswer({
    fieldId,
    value,
  }: {
    fieldId: string;
    value: string;
  }) {
    form.values = { ...values, [fieldId]: value };
    form.submissionSlugId = review?.submissionSlugId;
    form.responseSlugId = own?.responseSlugId;
    editor.remember();
  }
  let menu = $state(false);
  let withdrawal = $state.raw<
    | { kind: "withdraw"; responseSlugId: string; sourceVersion: string }
    | { kind: "cancelReview"; submissionSlugId: string; revision: number }
  >();
  const reviewedAnswers = $derived(
    withdrawal?.kind === "withdraw" &&
      own?.sourceVersion === withdrawal.sourceVersion
      ? own.answers
      : withdrawal?.kind === "cancelReview" &&
          pending?.submissionSlugId === withdrawal.submissionSlugId &&
          pending.revision === withdrawal.revision &&
          pending.body.kind === "gatheringResponse"
        ? pending.body.answers
        : undefined,
  );
  const startingCopy = $derived(copied && !pending && !rejected);
  const matchesResponse = $derived(
    form.responseSlugId === own?.responseSlugId &&
      form.submissionSlugId === review?.submissionSlugId,
  );
  const writing = $derived(
    (form.editing && matchesResponse) ||
      startingCopy ||
      (!own && canStart && !pending && !rejected),
  );
  const showForm = $derived(writing && (!closed || !!form.values));
  const showFormHeader = $derived(
    showForm && (startingCopy || (closed && !!(own ?? pending))),
  );
  const baseline = $derived(
    Object.fromEntries(
      (pending?.body.kind === "gatheringResponse"
        ? pending.body.answers
        : (own?.answers ?? [])
      ).map((a) => [a.fieldId, a.value]),
    ),
  );
  const values = $derived(
    matchesResponse ? (form.values ?? baseline) : baseline,
  );
  const fields = $derived(
    format.map((field) => {
      const value = values[field.fieldId] ?? "";
      const count = countUnicodeCodePoints(value);
      const error = !isPostgresText(value)
        ? m.survey_text_invalid()
        : count > field.characterLimit
          ? m.survey_text_too_long({
              limit: formatExactAmount(field.characterLimit),
            })
          : field.required && value && !value.trim()
            ? m.gathering_format_required()
            : undefined;
      return { ...field, value, count, error };
    }),
  );
  const total = $derived(fields.reduce((n, f) => n + f.count, 0));
  const showResponseBudget = $derived(
    format.reduce((sum, field) => sum + field.characterLimit, 0) >
      MAX_GATHERING_TEXT_LENGTH,
  );
  const parser = $derived(createGatheringAnswerParser(format));
  const answers = $derived.by(() => {
    if (fields.some((f) => f.error) || total > MAX_GATHERING_TEXT_LENGTH)
      return;
    try {
      return parser(fields.map(({ fieldId, value }) => ({ fieldId, value })));
    } catch {
      return;
    }
  });
  const changed = $derived(
    answers?.some((a) => a.value !== (baseline[a.fieldId] ?? "")),
  );
  // The admission belongs to this click, even if login replaces the editor.
  let admitting = $state(false);
  const busy = $derived(admitting || form.busy);
  const blocked = $derived(busy || !!form.uncertain || closed);
  const canEdit = $derived(!blocked && access.canContribute);
  const staleReview = $derived(
    form.editing && form.pendingRevision !== pending?.revision,
  );
  const canSubmit = $derived(canEdit && !staleReview && !!changed);
  let footerHeight = $state(0);

  // Login or the first survey answer can replace the opener with a skeleton
  // until the new viewer's private read completes.
  function restoreSubmitFocus(node: HTMLFormElement) {
    const active = editor;
    const frame = requestAnimationFrame(() => {
      active.state.restoreFocus = false;
      if (document.activeElement === document.body && !node.closest("[hidden]"))
        node
          .querySelector<HTMLButtonElement>('button[type="submit"]')
          ?.focus({ preventScroll: true });
    });
    return () => {
      cancelAnimationFrame(frame);
    };
  }

  async function edit(revise = false) {
    menu = false;
    if (!canEdit) return;
    form.editing = true;
    form.submissionSlugId = review?.submissionSlugId;
    form.pendingRevision = pending?.revision;
    form.responseSlugId = own?.responseSlugId;
    form.values =
      revise && review?.body.kind === "gatheringResponse"
        ? Object.fromEntries(
            review.body.answers.map((a) => [a.fieldId, a.value]),
          )
        : { ...baseline };
    editor.remember();
    await tick();
    document
      .getElementById(id)
      ?.querySelector<HTMLElement>("input,textarea")
      ?.focus();
  }
  function cancel() {
    editor.drafts.delete(conversationSlugId);
    form.responseSlugId = undefined;
    form.submissionSlugId = undefined;
    form.pendingRevision = undefined;
    form.values = undefined;
    form.editing = false;
    form.failed = false;
    form.restoreFocus = false;
  }
  type Answers = Extract<Outcome, { kind: "review" }>["answers"];
  function sameAnswers({
    sent,
    current,
  }: {
    sent: Answers;
    current: Answers | undefined;
  }) {
    return (
      sent.length === current?.length &&
      sent.every(
        ({ fieldId, value }, i) =>
          current[i]?.fieldId === fieldId && current[i].value === value,
      )
    );
  }
  async function perform(
    outcome: Outcome,
    write?: (confirm: (state: State) => void) => Promise<unknown>,
  ) {
    const client = session.client;
    if (!client || busy) return;
    let active = editor;
    const current = () => !signal.aborted && active === editor;
    let confirmedState: State | undefined;
    const reviewCheck = { conflict: false };
    const options = {
      client,
      signal,
      throwOnError: true,
      cache: "no-store",
      headers: apiLanguageHeaders(locale),
    } as const;
    async function identify() {
      if (active.owner || !current()) return;
      const identity = await refreshActiveSession({
        client: options.client,
        queryClient: cache,
      });
      await tick();
      if (
        identity.kind === "guest" &&
        identity.userId === viewerId &&
        !signal.aborted
      ) {
        const previous = active.state;
        active = editor;
        Object.assign(active.state, previous);
        editor.remember();
      }
    }
    form.busy = true;
    form.failed = false;
    form.uncertain = outcome;
    editor.remember();
    try {
      const confirmed = await confirmWrite({
        write:
          write &&
          (() =>
            write((state) => {
              confirmedState = state;
            })),
        signal,
        onReadError: session.reportSessionError,
        read: async () => {
          await identify();
          if (!current() || !viewerId) return false;
          if (outcome.kind === "save" || outcome.kind === "withdraw") {
            const { data } = await boundedBallotRequest({
              signal,
              request: (signal) =>
                postApiV1ConversationParticipantGatheringRead({
                  ...options,
                  signal,
                  body: { conversationSlugId, outcome },
                }),
            });
            if (data.confirmed) confirmedState = data;
            return data.confirmed;
          }
          const { data } = await boundedBallotRequest({
            signal,
            request: (signal) =>
              postApiV1ConversationSubmissionRead({
                ...options,
                signal,
                body: {
                  conversationSlugId,
                  audience: "author",
                  submissionSlugId: outcome.submissionSlugId,
                },
              }),
          });
          if (outcome.kind === "cancelReview")
            return (
              data.resolution?.status === "withdrawn" &&
              data.resolution.revision === outcome.revision
            );
          const saved = data.submissions.find(
            (row) => row.submissionSlugId === outcome.submissionSlugId,
          );
          if (saved?.body.kind !== "gatheringResponse") return false;
          // Another tab can win the same revision. Both sets of answers
          // follow the frozen field order, including empty optional fields.
          reviewCheck.conflict =
            saved.revision === outcome.revision &&
            !sameAnswers({
              sent: outcome.answers,
              current: saved.body.answers,
            });
          return saved.revision === outcome.revision && !reviewCheck.conflict;
        },
      });
      if (!current()) return;
      if (reviewCheck.conflict) {
        form.uncertain = undefined;
        form.failed = true;
        editor.remember();
        await reviews.refetch();
        return;
      }
      if (!confirmed) {
        form.uncertain = outcome;
        return;
      }
      try {
        await identify();
      } catch (error) {
        session.reportSessionError(error);
        // A first guest save can succeed before the new session is readable.
        // Keep its receipt and input until the viewer can be reconciled.
        return;
      }
      if (!current() || !viewerId) return;
      const message =
        outcome.kind === "save"
          ? own
            ? m.participant_gather_updated()
            : m.participant_gather_submitted()
          : outcome.kind === "review"
            ? m.participant_gather_review()
            : m.participant_gather_withdrawn();
      form.uncertain = undefined;
      if (outcome.kind === "withdraw" || outcome.kind === "save")
        form.withdrawn = outcome.kind === "withdraw";
      // Keep the confirmed response even if the following refresh fails.
      if (confirmedState) {
        const { queryKey } = ownGatheringResponseOptions({
          client,
          conversationSlugId,
          locale,
          getUserId: () => viewerId,
          onSessionError: session.reportSessionError,
        });
        cache.setQueryData(queryKey, confirmedState);
      }
      await Promise.all([
        refresh(outcome.kind === "withdraw" && !confirmedState),
        reviews.refetch(),
      ]);
      if (!current()) return;
      cancel();
      showSuccessToast({ id, message });
    } catch (error) {
      if (current()) {
        if (write && (outcome.kind === "save" || outcome.kind === "review"))
          forgetParticipationStatus({ cache, conversationSlugId });
        form.uncertain = undefined;
        editor.remember();
        session.reportSessionError(error);
        if (access.reportRestriction(error)) return;
        form.failed = true;
        await Promise.all([refresh(), reviews.refetch()]);
      }
    } finally {
      active.state.busy = false;
    }
  }
  async function submit(event: SubmitEvent) {
    event.preventDefault();
    const client = session.client;
    const isActive = () => !signal.aborted && formActive;
    if (
      !client ||
      !entry ||
      !isActive() ||
      !answers ||
      !canSubmit ||
      !event.submitter
    )
      return;
    const active = editor;
    const original = own;
    const sent = answers;
    const reviewRequired = approvalRequired;
    const originalReview = review;
    const target = pending;
    admitting = true;
    try {
      const result = await entry.requestParticipation({
        action: "contribute",
        opener: event.submitter,
        allowRecentStatus: true,
      });
      if (
        !isActive() ||
        result.kind === "interrupted" ||
        result.viewerId !== viewerId
      )
        return;
      if (editor !== active) {
        // A linked guest draft can already have moved with the session.
        // Never replace an account's existing draft or recovery receipt.
        if (!active.owner && !editor.drafts.has(conversationSlugId)) {
          form.values = active.state.values;
          editor.remember();
        } else if (
          editor.drafts.get(conversationSlugId) !==
          active.drafts.get(conversationSlugId)
        )
          return;
        form.restoreFocus = true;
      }
      if (result.kind !== "ready") return;
      const destination = editor;
      if (result.onboarded && viewerId) {
        const [loaded] = await Promise.all([
          awaitPersonal(),
          reviews.isFetching && reviews.refetch({ cancelRefetch: false }),
        ]);
        await tick();
        if (!loaded || !reviews.isSuccess || !personal) return;
      }
      if (
        !isActive() ||
        editor !== destination ||
        session.identityStatus !== "ready" ||
        !access.canContribute
      )
        return;
      if (
        closed ||
        !showForm ||
        !changed ||
        !!form.uncertain ||
        reviewRequired !== approvalRequired ||
        (result.onboarded &&
          viewerId &&
          reviews.data?.approvalRequired !== reviewRequired) ||
        original?.responseSlugId !== own?.responseSlugId ||
        original?.sourceVersion !== own?.sourceVersion ||
        originalReview?.revision !== review?.revision ||
        originalReview?.submissionSlugId !== review?.submissionSlugId ||
        originalReview?.status !== review?.status ||
        !sameAnswers({ sent, current: answers })
      ) {
        form.failed = true;
        return;
      }
    } finally {
      admitting = false;
    }
    const options = {
      client,
      signal,
      headers: apiLanguageHeaders(locale),
      throwOnError: true,
    } as const;
    if (reviewRequired || target) {
      const submissionSlugId =
        target?.submissionSlugId ?? generateRandomSlugId(16);
      const expectedRevision = target?.revision ?? 0;
      await perform(
        {
          kind: "review",
          submissionSlugId,
          revision: expectedRevision + 1,
          answers: sent,
        },
        () =>
          postApiV1ConversationSubmissionSave({
            ...options,
            body: {
              conversationSlugId,
              submissionSlugId,
              expectedRevision,
              body: {
                kind: "gatheringResponse",
                answers: sent,
                sourceVersion:
                  target?.body.kind === "gatheringResponse"
                    ? target.body.sourceVersion
                    : original?.sourceVersion,
              },
            },
          }),
      );
    } else {
      const newSourceVersion = crypto.randomUUID();
      await perform({ kind: "save", newSourceVersion }, async (confirm) => {
        const { data } = await postApiV1ConversationParticipantGatheringSave({
          ...options,
          body: {
            conversationSlugId,
            newSourceVersion,
            change: original
              ? {
                  action: "edit",
                  responseSlugId: original.responseSlugId,
                  sourceVersion: original.sourceVersion,
                  answers: sent,
                }
              : { action: "submit", answers: sent },
          },
        });
        confirm({ confirmed: true, canStart: false, response: data });
      });
    }
  }
  async function withdraw() {
    if (!reviewedAnswers) return;
    const target = withdrawal;
    withdrawal = undefined;
    const client = session.client;
    if (!client || !target) return;
    const options = { client, signal, throwOnError: true } as const;
    if (
      target.kind === "withdraw" &&
      own?.responseSlugId === target.responseSlugId
    ) {
      const { responseSlugId, sourceVersion } = target;
      await perform({ kind: "withdraw", responseSlugId }, () =>
        boundedBallotRequest({
          signal,
          request: (signal) =>
            postApiV1GatheringResponsesDelete({
              ...options,
              signal,
              body: { conversationSlugId, responseSlugId, sourceVersion },
            }),
        }),
      );
    } else if (target.kind === "cancelReview") {
      await perform(target, () =>
        boundedBallotRequest({
          signal,
          request: (signal) =>
            postApiV1ConversationSubmissionChange({
              ...options,
              signal,
              body: {
                conversationSlugId,
                submissionSlugId: target.submissionSlugId,
                expectedRevision: target.revision,
                change: { action: "withdraw" },
              },
            }),
        }),
      );
    }
  }
</script>

{#snippet actions()}
  <Popover
    bind:open={menu}
    label={m.authoring_response_preview()}
    triggerProps={{
      "aria-label": m.org_actions({ name: m.authoring_response_preview() }),
      disabled: busy || !!form.uncertain,
    }}
  >
    {#snippet trigger()}<Icon name="more" size={18} />{/snippet}
    <div class="grid gap-1 p-1">
      {#if canEdit && !writing}
        <Button variant="quiet" onclick={() => edit()}
          >{pending ? m.submission_edit() : m.authoring_edit_response()}</Button
        >
      {/if}
      {#if pending}
        <Button
          variant="danger"
          onclick={() => {
            menu = false;
            withdrawal = {
              kind: "cancelReview",
              submissionSlugId: pending.submissionSlugId,
              revision: pending.revision,
            };
          }}>{m.submission_withdraw()}</Button
        >
      {/if}
      {#if own}
        <Button
          variant="danger"
          onclick={() => {
            menu = false;
            withdrawal = {
              kind: "withdraw",
              responseSlugId: own.responseSlugId,
              sourceVersion: own.sourceVersion,
            };
          }}>{m.participant_gather_withdraw()}</Button
        >
      {/if}
    </div>
  </Popover>
{/snippet}

{#if viewerId && showReadRetry(reviews)}
  <ReadRetry
    message={m.participant_conversation_load_error()}
    loading={reviews.isFetching}
    retry={() => void reviews.refetch()}
  />
{/if}
{#if session.identityStatus === "checking" || (viewerId && (!personal || !reviews.data))}
  {#if !retryPersonal && !showReadRetry(reviews)}<ActivitySkeleton
      view="form"
    />{/if}
{:else if session.identityStatus === "unavailable" && !form.uncertain}
  <!-- A first guest save can still need its signed outcome check. -->
  <p role="status">{m.auth_session_error()}</p>
{:else}
  <Panel
    title={showFormHeader
      ? startingCopy
        ? m.participant_gather_amend()
        : m.authoring_response_preview()
      : undefined}
    actions={showFormHeader ? actions : undefined}
  >
    {#if form.withdrawn && !own && !pending && !rejected && !form.values}
      <p
        role="status"
        class={["text-statement text-ink-light italic", showForm && "mb-4"]}
      >
        {m.statement_deleted()}
      </p>
    {/if}
    {#if showForm}
      <form
        {id}
        {@attach form.restoreFocus && !busy ? restoreSubmitFocus : undefined}
        autocomplete="off"
        class="
          @container [--participation-footer-gutter:--spacing(4)]
          md:[--participation-footer-gutter:var(--panel-padding,28px)]
        "
        onsubmit={submit}
      >
        <div
          class="
            grid min-w-0 grid-cols-1 gap-5 wrap-anywhere
            [&_:is(input,textarea)]:scroll-mb-1.5
            @min-[15rem]:[&_:is(input,textarea)]:scroll-mb-[calc(var(--footer-height)+6px)]
          "
          style:--footer-height={`${footerHeight}px`}
        >
          {#each fields as field (field.fieldId)}
            {@const props = {
              required: field.required,
              "aria-describedby": showResponseBudget
                ? `${id}-budget`
                : undefined,
            }}
            <Field
              label={field.label}
              readonly={!canEdit}
              multiline={field.characterLimit > gatheringAnswerLimits.short ||
                /[\r\n]/u.test(baseline[field.fieldId] ?? "")}
              inputProps={props}
              textareaProps={props}
              bind:value={
                () => field.value,
                (value: string) => {
                  changeAnswer({ fieldId: field.fieldId, value });
                }
              }
              error={field.error}
              hint={formatCharacterCount({
                count: field.count,
                limit: field.characterLimit,
              })}
            />
          {/each}
          {#if showResponseBudget}
            <p class="text-end text-sm text-ink-light" id={`${id}-budget`}>
              {m.authoring_response_preview()}:
              {total > MAX_GATHERING_TEXT_LENGTH
                ? m.survey_text_too_long({
                    limit: formatExactAmount(MAX_GATHERING_TEXT_LENGTH),
                  })
                : formatCharacterCount({
                    count: total,
                    limit: MAX_GATHERING_TEXT_LENGTH,
                  })}
            </p>
          {/if}
        </div>
        {#if access.canContribute && (approvalRequired || pending)}<p
            class="mt-3 text-sm text-ink-light">{m.submission_hint()}</p
          >{/if}
        {#if !closed}
          <ParticipationSubmitFooter
            bind:pinnedHeight={footerHeight}
            action={{
              kind: "submit",
              loading: busy,
              disabled: !canSubmit,
              label:
                approvalRequired || pending
                  ? m.submission_send()
                  : startingCopy
                    ? m.participant_gather_changes()
                    : own
                      ? m.conversation_settings_save()
                      : m.participant_gather_submit(),
            }}
            secondary={form.editing ? cancelButton : undefined}
          />
        {/if}
        {#snippet cancelButton()}<Button
            type="button"
            variant="quiet"
            size="control"
            disabled={blocked}
            onclick={cancel}>{m.project_create_cancel()}</Button
          >{/snippet}
      </form>
    {:else}
      {#if review && (pending !== undefined || rejected)}
        <p class="mb-2 text-sm text-ink-light"
          >{pending ? m.submission_pending() : m.submission_rejected()}</p
        >
        {#if rejected && review.rejectionReason}<p
            dir="auto"
            class="mb-3 wrap-anywhere">{review.rejectionReason}</p
          >{/if}
      {/if}
      {@const displayed =
        (pending || rejected) && review?.body.kind === "gatheringResponse"
          ? review.body.answers
          : own?.answers}
      <div class="flex flex-wrap items-start justify-end gap-3">
        {#if displayed}
          <div class="min-w-0 flex-1 basis-48"
            ><ExpandableGatheringAnswers
              fields={getGatheringResponseFields({
                responseFormat: format,
                answers: displayed,
              })}
            /></div
          >
        {:else if !form.withdrawn}
          <p class="flex-1 basis-48 wrap-anywhere"
            >{isAmendment && !canStart
              ? m.participant_gather_no_own_help()
              : m.participant_gather_no_response()}</p
          >
        {/if}
        {#if own ?? pending}{@render actions()}{/if}
      </div>
      {#if own && (pending !== undefined || rejected)}
        <Disclosure label={m.submission_current_response()}>
          <ExpandableGatheringAnswers
            fields={getGatheringResponseFields({
              responseFormat: format,
              answers: own.answers,
            })}
          />
        </Disclosure>
      {/if}
      <div class="mt-6 flex flex-wrap justify-end gap-3">
        {#if rejected && canEdit}<Button
            variant="neutral"
            size="control"
            class="max-w-full wrap-anywhere whitespace-normal"
            onclick={() => edit(true)}>{m.participant_gather_revise()}</Button
          >{/if}
        <Button
          variant="solid"
          size="control"
          class="max-w-full wrap-anywhere whitespace-normal"
          href={browseHref}
          target={isEmbedRoute(page.route.id) ? "_blank" : undefined}
          rel="noopener noreferrer">{m.participant_gather_browse()}</Button
        >
      </div>
    {/if}
    {#if staleReview && writing}
      <p role="alert">{m.submission_changed()}</p>
    {:else if form.failed}
      <p role="alert">{m.participant_gather_failed()}</p>
    {/if}
    {#if form.uncertain && !busy}
      {@const outcome = form.uncertain}
      <p role="status">{m.org_write_uncertain()}</p>
      <Button variant="neutral" onclick={() => perform(outcome)}
        >{m.org_check_again()}</Button
      >
    {/if}
  </Panel>
{/if}
<Dialog
  variant="participant-action"
  headingRole="confirmation"
  bind:open={
    () => !!withdrawal,
    (open) => {
      if (!open) withdrawal = undefined;
    }
  }
  title={withdrawal?.kind === "cancelReview"
    ? m.submission_withdraw()
    : m.participant_gather_confirm()}
  description={withdrawal?.kind === "cancelReview"
    ? m.submission_withdraw_help()
    : m.participant_gather_confirm_help()}
  closeLabel={m.workspace_dialog_close()}
  dir={getTextDirection()}
>
  {#if reviewedAnswers}
    <ExpandableGatheringAnswers
      fields={getGatheringResponseFields({
        responseFormat: format,
        answers: reviewedAnswers,
      })}
    />
    {#if withdrawal?.kind === "withdraw" && pending}<p
        >{m.submission_withdraw_revision_help()}</p
      >{/if}
  {:else if withdrawal}<p role="status">{m.submission_changed()}</p>{/if}
  {#snippet footer()}<ConfirmationActions
      cancelLabel={m.project_create_cancel()}
      confirmDisabled={!reviewedAnswers}
      confirmLabel={withdrawal?.kind === "cancelReview"
        ? m.submission_withdraw()
        : m.participant_gather_withdraw()}
      oncancel={() => (withdrawal = undefined)}
      onconfirm={withdraw}
    />{/snippet}
</Dialog>
