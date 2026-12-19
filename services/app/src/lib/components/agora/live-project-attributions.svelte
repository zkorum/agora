<script lang="ts">
  import {
    createInfiniteQuery,
    createQuery,
    useQueryClient,
  } from "@tanstack/svelte-query";
  import { onDestroy, tick } from "svelte";
  import { SvelteSet } from "svelte/reactivity";

  import {
    hasHttpStatus,
    isUncertainWrite,
  } from "#lib/api/api-request-error.js";
  import {
    canonicalProjectAttributions,
    type EditableProjectAttribution,
    type OrganizationChoice,
    projectAttributionOptions,
    projectAttributionOrganizationOptions,
    projectAttributionsMatch,
    refreshPublicProjectCredits,
    saveProjectAttributions,
    stageProjectAttributionImage,
  } from "#lib/api/project-attributions.js";
  import { clearUnavailableProjectSettings } from "#lib/api/project-management-settings.js";
  import { showReadRetry } from "#lib/api/safe-read-retry.js";
  import { SessionChangedError } from "#lib/api/session-changed-error.js";
  import * as m from "#lib/paraglide/messages.js";
  import { getTextDirection } from "#lib/paraglide/runtime.js";
  import { getDisplayLocale } from "$components/shared/display-language-navigation.js";
  import {
    organizationImageMaxBytes,
    organizationImageTypes,
  } from "$logic/agora/organization-profile.js";
  import { projectAttributionRoleSchema } from "$logic/agora/project-attribution.js";
  import {
    optionalProjectText,
    projectHttpsUrlSchema,
  } from "$logic/agora/project-fields.js";
  import {
    displayLanguages,
    getDisplayLanguageItems,
  } from "$logic/shared/display-language.js";
  import { formatExactAmount } from "$logic/shared/format-amount.js";
  import Button from "$ui/shared/button.svelte";
  import Combobox from "$ui/shared/combobox.svelte";
  import Disclosure from "$ui/shared/disclosure.svelte";
  import Field from "$ui/shared/field.svelte";
  import ImagePicker from "$ui/shared/image-picker.svelte";
  import LoadingStatus from "$ui/shared/loading-status.svelte";
  import ReadRetry from "$ui/shared/read-retry.svelte";
  import Select from "$ui/shared/select.svelte";
  import { showSuccessToast } from "$ui/shared/toast.js";

  import { throwIfAborted } from "../../../../../shared/src/browser/abort.js";
  import { ZodSupportedDisplayLanguageCodes } from "../../../../../shared/src/languages.js";
  import {
    MAX_LENGTH_DESCRIPTION_CREATOR,
    MAX_LENGTH_NAME_CREATOR,
  } from "../../../../../shared/src/shared.js";
  import { generateRandomSlugId } from "../../../../../shared/src/slugId.js";
  import {
    type ProjectAttributionEditState,
    type SaveProjectAttributionsRequest,
    saveProjectAttributionsRequest,
  } from "../../../../../shared/src/types/project-attributions.js";
  import EditorDialog from "./editor-dialog.svelte";
  import ProjectAttributionSummary from "./project-attribution-summary.svelte";
  import { getProjectManagementSession } from "./project-management-session.js";
  import { projectAttributionRoleLabels } from "./project-presentation.js";

  let {
    projectSlugId,
    userId,
    disabled,
  }: {
    projectSlugId: string;
    userId: string;
    disabled: boolean;
  } = $props();

  type External = Extract<EditableProjectAttribution, { source: "external" }>;
  type Credit =
    | Exclude<EditableProjectAttribution, External>
    | (External & {
        imageEdit?: { kind: "replace"; file: File } | { kind: "remove" };
      });
  type Role = Credit["role"];
  type Language = External["localizations"][number]["languageCode"];
  interface Draft {
    baseline: ProjectAttributionEditState;
    attributions: Credit[];
  }
  interface Check {
    kind: "checking";
    body: SaveProjectAttributionsRequest;
    baseline: ProjectAttributionEditState;
    conflict: boolean;
  }
  type Issue = Check | { kind: "conflict" | "failed" };

  const session = getProjectManagementSession();
  const cache = useQueryClient();
  const id = $props.id();
  const locale = $derived(getDisplayLocale());
  const direction = $derived(getTextDirection());
  const scope = $derived([
    "project-attributions",
    userId,
    projectSlugId,
  ] as const);
  const readKey = $derived([...scope, "edit"]);
  const searchKey = $derived([...scope, "organizations"] as const);
  const roleLabels = $derived(projectAttributionRoleLabels());
  const languages = $derived(
    getDisplayLanguageItems({
      codes: ZodSupportedDisplayLanguageCodes.options,
      displayLocale: locale,
    }),
  );
  const pendingImages = new SvelteSet<string>();
  const stagedAssets = new WeakMap<File, string>();
  let mounted = true;
  let open = $state(false);
  let draft = $state<Draft>();
  let issue = $state.raw<Issue>();
  let invalidField = $state<string>();
  let saveController = $state.raw<AbortController>();
  let checking = $state(false);
  let searching = $state(false);
  let searchInput = $state("");
  // Opening the picker reads the first page without a Search submission.
  let searchTerm = $state<string>();
  let refreshingSearch = $state(false);
  const saving = $derived(saveController !== undefined);
  const busy = $derived(saving || checking);
  const frozen = $derived(
    disabled ||
      busy ||
      issue?.kind === "checking" ||
      issue?.kind === "conflict",
  );

  // The settings route keys this editor to both the account and project.
  function active() {
    return mounted && open && session.userId === userId;
  }
  function verifyScope(signal: AbortSignal) {
    throwIfAborted(signal);
    if (!active()) throw new SessionChangedError();
  }
  function denied(error: unknown) {
    return hasHttpStatus(error, [401, 403, 404]);
  }
  function reset() {
    saveController?.abort();
    saveController = undefined;
    draft = undefined;
    issue = undefined;
    invalidField = undefined;
    searching = false;
    searchInput = "";
    searchTerm = undefined;
    pendingImages.clear();
  }
  function revoke(fromRead = false) {
    const search = { queryKey: searchKey };
    void cache.cancelQueries(search);
    cache.removeQueries(search);
    if (!fromRead) {
      void cache.cancelQueries({ queryKey: readKey, exact: true });
      cache.setQueryData(readKey, null);
    }
    reset();
    clearUnavailableProjectSettings({ cache, userId, projectSlugId });
  }
  function close() {
    // The overview still observes the credits read after the editor closes.
    void cache.cancelQueries({ queryKey: searchKey });
    reset();
  }
  onDestroy(() => {
    mounted = false;
    saveController?.abort();
  });

  function readError(error: unknown, fromRead = false) {
    session.reportSessionError(error);
    if (!denied(error)) return false;
    revoke(fromRead);
    return true;
  }
  const read = createQuery(() =>
    projectAttributionOptions({
      queryKey: readKey,
      client: session.client,
      projectSlugId,
      verifyScope(signal) {
        throwIfAborted(signal);
        if (session.userId !== userId) throw new SessionChangedError();
      },
      enabled: open && session.userId === userId,
      onError: (error) => readError(error, true),
    }),
  );
  const values = $derived(draft?.attributions ?? read.data?.attributions ?? []);

  const organizations = createInfiniteQuery(() =>
    projectAttributionOrganizationOptions({
      queryKey: searchKey,
      client: session.client,
      projectSlugId,
      verifyScope,
      enabled: open && searching && !!read.data && session.userId === userId,
      onError: readError,
      language: locale,
      query: searchTerm ?? "",
    }),
  );
  const retryOrganizations = $derived(showReadRetry(organizations));
  const submittingSearch = $derived(
    refreshingSearch ||
      (searchTerm !== undefined &&
        organizations.isPending &&
        !retryOrganizations),
  );

  function creditField({ credit, field }: { credit: Credit; field: string }) {
    return `${id}-${credit.attributionSlugId}-${field}`;
  }
  async function focus(target: string) {
    await tick();
    if (active()) document.getElementById(target)?.focus();
  }
  function edit(update: (attributions: Credit[]) => void) {
    if (!active() || frozen || !read.data) return;
    draft ??= {
      baseline: read.data,
      attributions: read.data.attributions.map((credit): Credit =>
        credit.source === "external"
          ? {
              ...credit,
              localizations: credit.localizations.map((variant) => ({
                ...variant,
              })),
            }
          : { ...credit },
      ),
    };
    if (issue?.kind === "failed") issue = undefined;
    invalidField = undefined;
    update(draft.attributions);
  }
  function updateExternal({
    slugId,
    update,
  }: {
    slugId: string;
    update: (credit: Extract<Credit, { source: "external" }>) => void;
  }) {
    edit((credits) => {
      const credit = credits.find(
        (entry) => entry.attributionSlugId === slugId,
      );
      if (credit?.source === "external") update(credit);
    });
  }
  function availableRoles({
    organizationSlugId,
    attributionSlugId,
  }: {
    organizationSlugId: string;
    attributionSlugId?: string;
  }) {
    return projectAttributionRoleSchema.options.filter(
      (role) =>
        !values.some(
          (credit) =>
            credit.source === "organization" &&
            credit.attributionSlugId !== attributionSlugId &&
            credit.organizationSlugId === organizationSlugId &&
            credit.role === role,
        ),
    );
  }
  function addOrganization(choice: OrganizationChoice) {
    const role = availableRoles(choice).at(0);
    if (!role || frozen) return;
    const credit: Credit = {
      ...choice,
      role,
      source: "organization",
      attributionSlugId: generateRandomSlugId(16),
    };
    edit((credits) => credits.push(credit));
    searching = false;
    void focus(creditField({ credit, field: "role" }));
  }
  function addExternal() {
    if (frozen) return;
    const credit: Credit = {
      source: "external",
      attributionSlugId: generateRandomSlugId(16),
      role: "project_owner",
      defaultLanguageCode: undefined,
      displayName: "",
      description: "",
      localizations: [],
    };
    edit((credits) => credits.push(credit));
    void focus(creditField({ credit, field: "name" }));
  }
  function remove(credit: Credit) {
    const index = values.findIndex(
      ({ attributionSlugId }) => attributionSlugId === credit.attributionSlugId,
    );
    if (index < 0) return;
    edit((credits) => credits.splice(index, 1));
    const adjacent = values.at(index) ?? values.at(-1);
    void focus(
      adjacent
        ? creditField({
            credit: adjacent,
            field: adjacent.source === "external" ? "name" : "role",
          })
        : `${id}-add-external`,
    );
  }

  const dirty = $derived(
    !!draft &&
      (draft.attributions.some(
        (credit) => credit.source === "external" && credit.imageEdit,
      ) ||
        canonicalProjectAttributions(draft.attributions) !==
          canonicalProjectAttributions(draft.baseline.attributions)),
  );
  function payload(credit: Credit) {
    if (credit.source === "organization") {
      const { attributionSlugId, organizationSlugId, role, source } = credit;
      return { attributionSlugId, organizationSlugId, role, source };
    }
    const {
      attributionSlugId,
      role,
      source,
      defaultLanguageCode,
      displayName,
      description,
      websiteUrl,
      localizations,
      imageEdit,
    } = credit;
    return {
      attributionSlugId,
      role,
      source,
      defaultLanguageCode,
      displayName,
      description,
      websiteUrl: optionalProjectText(websiteUrl ?? ""),
      localizations: localizations.map((variant) => ({ ...variant })),
      imageChange: imageEdit?.kind === "remove" ? imageEdit : undefined,
    };
  }
  function validate() {
    const editing = draft;
    if (!editing) return;
    for (const credit of editing.attributions) {
      if (
        credit.source === "external" &&
        credit.websiteUrl?.trim() &&
        !projectHttpsUrlSchema.safeParse(credit.websiteUrl).success
      ) {
        invalidField = creditField({ credit, field: "website" });
        void focus(invalidField);
        return;
      }
    }
    const result = saveProjectAttributionsRequest.safeParse({
      projectSlugId,
      expectedRevision: editing.baseline.revision,
      attributions: editing.attributions.map(payload),
    });
    if (result.success) return result.data;
    const path = result.error.issues.at(0)?.path;
    if (path?.[0] === "attributions" && typeof path[1] === "number") {
      const credit = editing.attributions.at(path[1]);
      if (credit?.source === "external") {
        const variant =
          path[2] === "localizations" && typeof path[3] === "number"
            ? credit.localizations[path[3]]
            : undefined;
        invalidField = creditField({
          credit,
          field: variant
            ? `name-${variant.languageCode}`
            : path[2] === "defaultLanguageCode"
              ? "language"
              : path[2] === "websiteUrl"
                ? "website"
                : "name",
        });
        void focus(invalidField);
        return;
      }
    }
    issue = { kind: "failed" };
  }
  function finish(data: ProjectAttributionEditState) {
    cache.setQueryData(readKey, data);
    refreshPublicProjectCredits(cache);
    showSuccessToast({
      id: "project-attributions-saved",
      message: m.project_credits_saved(),
    });
    open = false;
    reset();
  }
  async function reconcile(attempt: Check) {
    const result = await read.refetch();
    if (!active() || issue !== attempt || result.isError || !result.data)
      return false;
    if (
      !attempt.conflict &&
      projectAttributionsMatch({ saved: result.data, ...attempt })
    ) {
      finish(result.data);
      return true;
    } else {
      issue = {
        kind:
          result.data.revision !== attempt.body.expectedRevision
            ? "conflict"
            : "failed",
      };
    }
    return false;
  }
  async function check() {
    if (!active() || busy || issue?.kind !== "checking") return;
    const attempt = issue;
    checking = true;
    try {
      await reconcile(attempt);
    } finally {
      checking = false;
    }
    if (issue !== attempt) void focus(`${id}-issue`);
  }
  async function save(): Promise<boolean | undefined> {
    const client = session.client;
    const editing = draft;
    if (
      !active() ||
      !client ||
      !editing ||
      frozen ||
      !dirty ||
      pendingImages.size
    )
      return false;
    const body = validate();
    if (!body) return undefined;
    issue = undefined;
    const controller = new AbortController();
    saveController = controller;
    const { signal } = controller;
    let writeStarted = false;
    try {
      for (const [index, credit] of editing.attributions.entries()) {
        const submitted = body.attributions.at(index);
        if (
          credit.source !== "external" ||
          credit.imageEdit?.kind !== "replace" ||
          submitted?.source !== "external"
        )
          continue;
        const { file } = credit.imageEdit;
        let assetSlugId = stagedAssets.get(file);
        if (!assetSlugId) {
          assetSlugId = generateRandomSlugId(16);
          await stageProjectAttributionImage({
            client,
            projectSlugId,
            assetSlugId,
            file,
            signal,
          });
          verifyScope(signal);
          stagedAssets.set(file, assetSlugId);
        }
        submitted.imageChange = { kind: "replace", assetSlugId };
      }
      verifyScope(signal);
      writeStarted = true;
      const data = await saveProjectAttributions({
        client,
        body,
        signal,
        baseline: editing.baseline,
      });
      verifyScope(signal);
      const attempt: Check = {
        kind: "checking",
        body,
        baseline: editing.baseline,
        conflict: false,
      };
      if (
        data &&
        (read.data?.revision === body.expectedRevision ||
          read.data?.revision === data.revision)
      ) {
        await cache.cancelQueries({ queryKey: readKey, exact: true });
        verifyScope(signal);
        finish(data);
        return true;
      }
      issue = attempt;
      return await reconcile(attempt);
    } catch (error) {
      if (!active() || signal.aborted) return false;
      session.reportSessionError(error);
      if (denied(error)) revoke();
      else if (
        writeStarted &&
        (hasHttpStatus(error, 409) || isUncertainWrite(error))
      ) {
        const attempt: Check = {
          kind: "checking",
          body,
          baseline: editing.baseline,
          conflict: hasHttpStatus(error, 409),
        };
        issue = attempt;
        return await reconcile(attempt);
      } else {
        if (hasHttpStatus(error, 410)) {
          for (const credit of editing.attributions)
            if (
              credit.source === "external" &&
              credit.imageEdit?.kind === "replace"
            )
              stagedAssets.delete(credit.imageEdit.file);
        }
        issue = { kind: "failed" };
      }
      return false;
    } finally {
      if (saveController === controller) saveController = undefined;
    }
  }
  function issueMessage() {
    if (issue?.kind === "checking") return m.project_credits_unconfirmed();
    if (issue?.kind === "conflict") return m.project_credits_conflict();
    if (issue?.kind === "failed") return m.project_credits_failed();
  }
  async function submit(event: SubmitEvent) {
    event.preventDefault();
    if (!(await save()) && issue) await focus(`${id}-issue`);
  }
  async function search(event: SubmitEvent) {
    event.preventDefault();
    if (frozen || submittingSearch) return;
    const query = searchInput.trim();
    if (query !== (searchTerm ?? "")) {
      searchTerm = query;
      return;
    }
    if (organizations.isFetching) return;
    refreshingSearch = true;
    try {
      await organizations.refetch();
    } finally {
      refreshingSearch = false;
    }
  }
</script>

<section
  class="grid min-w-0 grid-cols-1 gap-3 border-t border-sky-lighter pt-6"
  aria-labelledby={`${id}-heading`}
>
  <h2 id={`${id}-heading`} class="text-lg font-semibold"
    >{m.project_create_credits()}</h2
  >
  <p class="text-ink-light">{m.project_create_credits_description()}</p>
  <ProjectAttributionSummary
    {projectSlugId}
    {userId}
    attributions={read.data?.attributions}
    action={{
      id: `${id}-open`,
      disabled: disabled || !session.client || session.userId !== userId,
      open: () => (open = true),
    }}
  />
</section>

<EditorDialog
  internal
  reopen={() => {
    if (!disabled) open = true;
  }}
  bind:open
  {dirty}
  {busy}
  onLocalClose={close}
  onNavigationDiscard={close}
  title={m.project_workspace_edit_public_credits()}
  description={m.project_create_credits_description()}
  closeLabel={m.workspace_dialog_close()}
  dir={direction}
  variant="settings"
  contentProps={{
    onCloseAutoFocus: (event: Event) => {
      event.preventDefault();
      document.getElementById(`${id}-open`)?.focus();
    },
  }}
>
  <div class="grid gap-4 overflow-y-auto overscroll-contain pb-3">
    {#if read.data === null}
      <p
        {@attach (node: HTMLParagraphElement) => {
          node.focus();
        }}
        tabindex="-1"
        role="status">{m.project_create_not_found()}</p
      >
      <Button
        variant="neutral"
        size="control"
        class="justify-self-start"
        loading={read.isFetching}
        onclick={() => read.refetch()}>{m.project_create_retry()}</Button
      >
    {:else if showReadRetry(read) && !issue && !busy}
      <ReadRetry
        message={m.project_credits_read_failed()}
        label={m.project_create_retry()}
        loading={read.isFetching}
        retry={() => void read.refetch()}
      />
    {:else if !read.data}
      <LoadingStatus label={m.project_create_options_loading()} />
    {/if}
    {#if read.data}
      <form
        id={`${id}-form`}
        novalidate
        class="grid min-w-0 gap-4"
        onsubmit={submit}
        aria-busy={busy}
      >
        {#each values as credit, index (credit.attributionSlugId)}
          {@const slugId = credit.attributionSlugId}
          {@const number = formatExactAmount(index + 1)}
          {@const roleField = creditField({ credit, field: "role" })}
          <fieldset
            class="grid min-w-0 gap-3 rounded-xl border border-sky-lighter p-4"
            disabled={frozen}
          >
            <legend class="px-1 font-semibold"
              >{m.project_create_credit_label({ number })}</legend
            >
            {#if credit.source === "organization"}
              <p class="font-medium">{@render organizationName(credit)}</p>
            {:else}
              {@const name = creditField({ credit, field: "name" })}
              <Field
                label={m.project_create_credit_name()}
                error={invalidField === name
                  ? m.project_form_credit_name_required()
                  : undefined}
                bind:value={
                  () => credit.displayName,
                  (value: string) => {
                    updateExternal({
                      slugId,
                      update: (row) => (row.displayName = value),
                    });
                  }
                }
                inputProps={{
                  id: name,
                  dir: "auto",
                  required: true,
                  maxlength: MAX_LENGTH_NAME_CREATOR,
                }}
              />
            {/if}
            <Select
              type="single"
              variant="field"
              dir={direction}
              label={m.project_create_credit_role()}
              placeholder={m.project_create_credit_role()}
              triggerProps={{ id: roleField }}
              disabled={frozen}
              value={credit.role}
              items={projectAttributionRoleSchema.options.map((value) => ({
                value,
                label: roleLabels[value],
                disabled:
                  credit.source === "organization" &&
                  !availableRoles(credit).includes(value),
              }))}
              onValueChange={(role: Role | undefined) => {
                if (!role) return;
                edit((rows) => {
                  const row = rows.find(
                    (entry) => entry.attributionSlugId === slugId,
                  );
                  if (row) row.role = role;
                });
              }}
            />
            {#if credit.source === "external"}
              {@render externalFields(credit)}
            {/if}
            <Button
              variant="quiet"
              class="justify-self-start"
              disabled={frozen}
              onclick={() => {
                remove(credit);
              }}>{m.project_create_remove_credit({ number })}</Button
            >
          </fieldset>
        {/each}
      </form>

      <div class="flex flex-wrap gap-2">
        <Button
          id={`${id}-add-organization`}
          variant="neutral"
          size="control"
          disabled={frozen}
          aria-expanded={searching}
          aria-controls={`${id}-organizations`}
          onclick={() => {
            searching = !searching;
            if (searching) void focus(`${id}-search`);
          }}>{m.project_credits_add_organization()}</Button
        >
        <Button
          id={`${id}-add-external`}
          variant="neutral"
          size="control"
          disabled={frozen}
          onclick={addExternal}>{m.project_credits_add_external()}</Button
        >
      </div>
      <div id={`${id}-organizations`} hidden={!searching}>
        {#if searching}
          <div class="grid gap-3 rounded-xl border border-sky-lighter p-4">
            <form class="flex flex-wrap items-end gap-3" onsubmit={search}>
              <div class="min-w-0 flex-auto">
                <Field
                  label={m.project_ownership_search()}
                  bind:value={searchInput}
                  inputProps={{
                    id: `${id}-search`,
                    type: "search",
                    maxlength: 200,
                    disabled: frozen,
                  }}
                />
              </div>
              <Button
                variant="neutral"
                size="control"
                type="submit"
                loading={submittingSearch}
                disabled={frozen ||
                  (organizations.isFetching &&
                    searchInput.trim() === (searchTerm ?? ""))}
                >{m.explore_search()}</Button
              >
            </form>
            {#if retryOrganizations && !refreshingSearch}
              <fieldset disabled={frozen}>
                <ReadRetry
                  message={m.authoring_action_failed()}
                  label={m.project_create_retry()}
                  loading={organizations.isFetching}
                  retry={() =>
                    void (organizations.isFetchNextPageError
                      ? organizations.fetchNextPage()
                      : organizations.refetch())}
                />
              </fieldset>
            {:else if organizations.isPending}
              {#if submittingSearch}
                <p class="sr-only" role="status"
                  >{m.project_create_options_loading()}</p
                >
              {:else}
                <LoadingStatus label={m.project_create_options_loading()} />
              {/if}
            {/if}
            {#if organizations.data}
              {@const choices = organizations.data.pages.flatMap(
                ({ organizations }) => organizations,
              )}
              {#if choices.length === 0 && !organizations.isError}
                <p role="status">{m.project_ownership_no_matches()}</p>
              {:else}
                <ul class="grid gap-1">
                  {#each choices as choice (choice.organizationSlugId)}
                    <li>
                      <Button
                        variant="quiet"
                        size="control"
                        aria-label={choice.organizationHandle
                          ? `${choice.displayName} @${choice.organizationHandle}`
                          : choice.displayName}
                        disabled={frozen || availableRoles(choice).length === 0}
                        onclick={() => {
                          addOrganization(choice);
                        }}>{@render organizationName(choice)}</Button
                      >
                    </li>
                  {/each}
                </ul>
              {/if}
              {#if organizations.hasNextPage && !retryOrganizations}
                <Button
                  variant="neutral"
                  size="control"
                  class="justify-self-start"
                  disabled={frozen ||
                    (organizations.isFetching &&
                      !organizations.isFetchingNextPage)}
                  loading={organizations.isFetchingNextPage}
                  onclick={() => organizations.fetchNextPage()}
                  >{m.selector_load_more()}</Button
                >
              {/if}
            {/if}
          </div>
        {/if}
      </div>
    {/if}
  </div>
  {#snippet footer(requestCancel)}
    <div class="grid w-full gap-3">
      {#if issue && !saving}
        <p id={`${id}-issue`} role="alert" tabindex="-1">{issueMessage()}</p>
        {#if issue.kind === "checking"}
          <Button
            variant="neutral"
            size="control"
            class="justify-self-start"
            loading={checking}
            onclick={check}>{m.project_create_check_again()}</Button
          >
        {:else if issue.kind === "conflict"}
          <Button
            variant="neutral"
            size="control"
            class="justify-self-start"
            onclick={() => {
              draft = undefined;
              issue = undefined;
              void focus(`${id}-add-organization`);
            }}>{m.project_credits_use_saved()}</Button
          >
        {/if}
      {/if}
      <div class="flex flex-wrap justify-end gap-3">
        <Button
          variant="neutral"
          size="control"
          disabled={busy}
          onclick={requestCancel}>{m.project_create_cancel()}</Button
        >
        {#if read.data}
          <Button
            variant="solid"
            size="control"
            type="submit"
            form={`${id}-form`}
            disabled={frozen || !dirty || pendingImages.size > 0}
            loading={saving}>{m.project_credits_save()}</Button
          >
        {/if}
      </div>
    </div>
  {/snippet}
</EditorDialog>

{#snippet organizationName({
  displayName,
  organizationHandle,
}: OrganizationChoice)}
  <span class="min-w-0 text-start wrap-anywhere whitespace-normal">
    <bdi>{displayName}</bdi>
    {#if organizationHandle}
      <bdi class="ms-1 text-xs text-ink-light" dir="ltr"
        >@{organizationHandle}</bdi
      >
    {/if}
  </span>
{/snippet}

{#snippet externalFields(credit: Extract<Credit, { source: "external" }>)}
  {@const slugId = credit.attributionSlugId}
  {@const website = creditField({ credit, field: "website" })}
  {@const languageId = creditField({ credit, field: "language" })}
  <Field
    label={m.project_create_credit_description()}
    multiline
    bind:value={
      () => credit.description,
      (value: string) => {
        updateExternal({ slugId, update: (row) => (row.description = value) });
      }
    }
    textareaProps={{
      dir: "auto",
      rows: 2,
      maxlength: MAX_LENGTH_DESCRIPTION_CREATOR,
    }}
  />
  <Field
    label={m.project_create_credit_website()}
    placeholder="https://"
    error={invalidField === website ? m.project_form_https_url() : undefined}
    bind:value={
      () => credit.websiteUrl ?? "",
      (value: string) => {
        updateExternal({ slugId, update: (row) => (row.websiteUrl = value) });
      }
    }
    inputProps={{ id: website, inputmode: "url", dir: "ltr" }}
  />
  <Combobox
    type="single"
    variant="field"
    dir={direction}
    label={m.project_create_credit_language()}
    placeholder={m.project_create_credit_language()}
    error={invalidField === languageId
      ? m.project_credits_choose_language()
      : undefined}
    rootProps={{ required: true }}
    inputProps={{ id: languageId }}
    items={languages.map((language) => ({
      ...language,
      disabled: credit.localizations.some(
        ({ languageCode }) => languageCode === language.value,
      ),
    }))}
    disabled={frozen}
    value={credit.defaultLanguageCode}
    onValueChange={(value: Language | undefined) => {
      if (value)
        updateExternal({
          slugId,
          update: (row) => (row.defaultLanguageCode = value),
        });
    }}
  />
  {#each credit.localizations as variant (variant.languageCode)}
    {@const language = displayLanguages[variant.languageCode].label}
    {@const name = creditField({
      credit,
      field: `name-${variant.languageCode}`,
    })}
    <div class="grid gap-1">
      <Field
        label={m.project_credits_localized_name({ language })}
        error={invalidField === name
          ? m.project_form_credit_name_required()
          : undefined}
        bind:value={
          () => variant.displayName,
          (value: string) => {
            updateExternal({
              slugId,
              update: (row) => {
                const current = row.localizations.find(
                  ({ languageCode }) => languageCode === variant.languageCode,
                );
                if (current) current.displayName = value;
              },
            });
          }
        }
        inputProps={{
          id: name,
          dir: "auto",
          required: true,
          maxlength: MAX_LENGTH_NAME_CREATOR,
        }}
      />
      <Button
        variant="quiet"
        class="justify-self-start"
        disabled={frozen}
        onclick={() => {
          updateExternal({
            slugId,
            update: (row) =>
              (row.localizations = row.localizations.filter(
                ({ languageCode }) => languageCode !== variant.languageCode,
              )),
          });
          void focus(creditField({ credit, field: "add-language" }));
        }}>{m.org_profile_remove_translation({ language })}</Button
      >
    </div>
  {/each}
  {@const unused = languages.filter(
    ({ value }) =>
      value !== credit.defaultLanguageCode &&
      !credit.localizations.some(({ languageCode }) => languageCode === value),
  )}
  <Combobox
    type="single"
    variant="field"
    dir={direction}
    label={m.org_profile_add_translation()}
    placeholder={m.org_profile_add_translation()}
    inputProps={{ id: creditField({ credit, field: "add-language" }) }}
    items={unused}
    value={undefined}
    disabled={frozen || unused.length === 0}
    onValueChange={(value: Language | undefined) => {
      if (!value) return;
      updateExternal({
        slugId,
        update: (row) =>
          row.localizations.push({ languageCode: value, displayName: "" }),
      });
      void focus(creditField({ credit, field: `name-${value}` }));
    }}
  />
  <Disclosure label={m.project_create_credit_image_file()}>
    {@const label = m.project_create_credit_image_file()}
    {@const change = credit.imageEdit}
    <div class="grid gap-3 pt-2">
      {#if !read.data?.uploadsEnabled}
        <p class="text-sm text-ink-light">{m.org_profile_uploads_disabled()}</p>
      {/if}
      <ImagePicker
        {label}
        disabled={frozen || !read.data?.uploadsEnabled}
        value={change?.kind === "replace" ? change.file : undefined}
        hasImage={change?.kind === "replace" ||
          (change?.kind !== "remove" && !!credit.imageUrl)}
        maxBytes={organizationImageMaxBytes}
        dropArea={{
          label: m.org_drop(),
          types: organizationImageTypes,
          requirements: m.org_image_requirements(),
        }}
        onPendingChange={(pending) => {
          if (pending) pendingImages.add(slugId);
          else pendingImages.delete(slugId);
        }}
        onValueChange={(file: File | undefined) => {
          updateExternal({
            slugId,
            update: (row) =>
              (row.imageEdit = file ? { kind: "replace", file } : undefined),
          });
        }}
      >
        {#snippet renderPreview(attachment)}
          {#if attachment}
            <img
              {@attach attachment}
              alt=""
              class="h-20 rounded-lg object-contain"
            />
          {:else if credit.imageUrl && !change}
            <img
              src={credit.imageUrl}
              alt=""
              class="h-20 rounded-lg object-contain"
            />
          {/if}
        {/snippet}
        {#snippet actions()}
          {#if change}
            <Button
              variant="quiet"
              disabled={frozen}
              onclick={() => {
                updateExternal({
                  slugId,
                  update: (row) => (row.imageEdit = undefined),
                });
              }}>{m.org_profile_reset_image({ label })}</Button
            >
          {:else if credit.imageUrl ?? credit.imageAssetSlugId}
            <Button
              variant="quiet"
              disabled={frozen}
              aria-label={m.image_picker_remove_label({ label })}
              onclick={() => {
                updateExternal({
                  slugId,
                  update: (row) => (row.imageEdit = { kind: "remove" }),
                });
              }}>{m.image_picker_remove()}</Button
            >
          {/if}
        {/snippet}
      </ImagePicker>
    </div>
  </Disclosure>
{/snippet}
