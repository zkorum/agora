<script lang="ts">
  import { tick } from "svelte";

  import type {
    OrganizationCreationCheck,
    OrganizationCreationForm,
  } from "#lib/api/organization-creation.js";
  import * as m from "#lib/paraglide/messages.js";
  import { getLocale, type Locale, locales } from "#lib/paraglide/runtime.js";
  import {
    displayLanguageCode,
    getDisplayLanguageItems,
  } from "$logic/shared/display-language.js";
  import AdaptiveSingleSelect from "$ui/shared/adaptive-single-select.svelte";
  import Button from "$ui/shared/button.svelte";
  import Dialog from "$ui/shared/dialog.svelte";
  import Field from "$ui/shared/field.svelte";

  import { MAX_LENGTH_NAME_CREATOR } from "../../../../../shared/src/shared.js";

  let {
    open = $bindable(),
    pending,
    busy,
    check,
    oncreate,
    oncheck,
  }: {
    open: boolean;
    pending: boolean;
    busy: boolean;
    check: OrganizationCreationCheck;
    oncreate: (input: OrganizationCreationForm) => Promise<void>;
    oncheck: () => Promise<void>;
  } = $props();

  const id = $props.id();
  let formOpen = $state(false);
  let submitting = $state(false);
  let displayName = $state("");
  let language = $state<Locale | undefined>(getLocale());
  let checkButton = $state<HTMLButtonElement | null>(null);
  const languages = $derived(
    getDisplayLanguageItems({ codes: locales, displayLocale: getLocale() }),
  );
  const canRetry = $derived(check === "retry");
  const showForm = $derived(
    check !== "unavailable" &&
      (canRetry || submitting || (formOpen && !pending)),
  );

  async function openForm() {
    formOpen = true;
    await tick();
    document.getElementById(`${id}-name`)?.focus();
  }

  async function submit(event: SubmitEvent) {
    event.preventDefault();
    if (!showForm || busy || !displayName.trim() || !language) return;
    submitting = true;
    try {
      await oncreate({
        displayName: displayName.trim(),
        defaultLanguageCode: displayLanguageCode(language),
      });
    } finally {
      submitting = false;
    }
    await tick();
    if (open && pending) checkButton?.focus();
  }
</script>

<Dialog
  bind:open
  title={check === "unavailable"
    ? m.org_public_unavailable()
    : showForm
      ? m.org_create()
      : pending
        ? m.org_create_check_title()
        : m.project_create_organization_first()}
  description={check === "unavailable"
    ? undefined
    : showForm
      ? m.org_create_public()
      : pending
        ? m.org_create_check_description()
        : m.project_create_organization_first_description()}
  closeLabel={m.workspace_dialog_close()}
  closeDisabled={busy}
  contentProps={busy
    ? {
        onEscapeKeydown: (event: Event) => {
          event.preventDefault();
        },
        onInteractOutside: (event: Event) => {
          event.preventDefault();
        },
      }
    : undefined}
>
  {#if showForm}
    <form {id} onsubmit={submit} class="flex flex-col gap-4">
      <Field
        label={m.org_name()}
        bind:value={displayName}
        inputProps={{
          id: `${id}-name`,
          disabled: busy,
          required: true,
          maxlength: MAX_LENGTH_NAME_CREATOR,
        }}
      />
      <AdaptiveSingleSelect
        label={m.org_create_language()}
        placeholder={m.org_create_language()}
        items={languages}
        bind:value={language}
        required
        disabled={busy}
      />
    </form>
  {/if}
  {#if check === "failed"}
    <p role="status"
      >{pending ? m.org_create_check_unavailable() : m.org_create_failed()}</p
    >
  {/if}
  {#if canRetry}
    <p role="status">{m.org_create_not_found()}</p>
  {/if}
  {#snippet footer()}
    <Button variant="neutral" disabled={busy} onclick={() => (open = false)}>
      {pending || check === "unavailable"
        ? m.workspace_dialog_close()
        : m.project_create_cancel()}
    </Button>
    {#if showForm}
      {#if canRetry}
        <Button variant="quiet" loading={busy} onclick={oncheck}
          >{m.project_create_check_again()}</Button
        >
      {/if}
      <Button
        variant="solid"
        type="submit"
        form={id}
        loading={busy}
        disabled={!displayName.trim() || !language}
      >
        {m.org_create()}
      </Button>
    {:else if pending}
      <Button
        variant="solid"
        bind:ref={checkButton}
        loading={busy}
        onclick={oncheck}>{m.project_create_check_again()}</Button
      >
    {:else if check !== "unavailable"}
      <Button variant="solid" onclick={openForm}>{m.org_create()}</Button>
    {/if}
  {/snippet}
</Dialog>
