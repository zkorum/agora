<script lang="ts">
  import { tick } from "svelte";

  import * as m from "#lib/paraglide/messages.js";
  import type { AccountAction } from "$logic/agora/account-settings-url.js";
  import type { WorkspaceUser } from "$ui/agora/view-types.js";
  import Button from "$ui/shared/button.svelte";
  import Field from "$ui/shared/field.svelte";
  import SixDigitInput from "$ui/shared/six-digit-input.svelte";

  import {
    MAX_LENGTH_USERNAME,
    MIN_LENGTH_USERNAME,
  } from "../../../../../shared/src/shared.js";
  import {
    normalizeEmail,
    zodEmail,
  } from "../../../../../shared/src/types/zod-email.js";

  let {
    account,
    action,
    href,
    onback,
  }: {
    account: WorkspaceUser;
    action: AccountAction | undefined;
    href: (action: AccountAction) => string;
    onback: () => void;
  } = $props();
  const id = $props.id();
  const edits = $derived(account.previewActions);
  let username = $derived(account.username ?? "");
  let email = $state("");
  let verification = $state<string>();
  let code = $state("");
  let error = $state("");
  async function requestCode(address: string) {
    verification = address;
    error = "";
    await tick();
    document.getElementById(`${id}-code`)?.focus();
  }
  function verify(event: SubmitEvent) {
    event.preventDefault();
    if (!edits || !verification || !/^[0-9]{6}$/.test(code)) return;
    const saved = edits.addEmail(verification);
    if (saved) onback();
    else error = m.auth_request_error();
  }
  function saveUsername(event: SubmitEvent) {
    event.preventDefault();
    const outcome = edits?.changeUsername(username);
    if (outcome === "saved") onback();
    else
      error =
        outcome === "taken"
          ? m.auth_username_taken()
          : m.settings_username_rules();
  }
</script>

{#snippet cancel()}
  <Button variant="neutral" size="control" onclick={onback}
    >{m.project_create_cancel()}</Button
  >
{/snippet}

{#snippet detail(
  label: string,
  value: string | undefined,
  edit: AccountAction,
  enabled: boolean,
  editLabel: string,
)}
  <div
    class="
      grid gap-1 py-4
      first:pt-0
      last:pb-0
    "
  >
    <dt
      tabindex="-1"
      data-account-value={edit}
      class="text-sm font-semibold text-ink-light">{label}</dt
    >
    <dd
      class="
        flex min-w-0 flex-wrap items-center justify-between gap-x-4 gap-y-2
      "
    >
      {#if value}<bdi class="text-base wrap-anywhere text-ink-dark select-text"
          >{value}</bdi
        >{/if}
      {#if enabled && edits}<Button
          href={href(edit)}
          data-account-action={edit}
          variant="neutral"
          size="control"
          class="min-h-11">{editLabel}</Button
        >{/if}
    </dd>
  </div>
{/snippet}

{#if edits && action === "username"}
  <form class="grid gap-4" onsubmit={saveUsername}>
    <Field
      label={m.settings_username()}
      labelSize="base"
      bind:value={username}
      error={error || undefined}
      hint={m.settings_username_rules()}
      inputProps={{
        autocomplete: "username",
        autocapitalize: "none",
        spellcheck: false,
        required: true,
        minlength: MIN_LENGTH_USERNAME,
        maxlength: MAX_LENGTH_USERNAME,
        pattern: "[a-z0-9_]+",
        oninput: () => {
          error = "";
        },
      }}
    />
    <div class="flex flex-wrap justify-end gap-2">
      {@render cancel()}
      <Button
        variant="solid"
        size="control"
        type="submit"
        disabled={!username || username === account.username}
        >{m.conversation_settings_save()}</Button
      >
    </div>
  </form>
{:else if edits && action === "add-email" && !account.email}
  {#if verification}
    <form class="grid gap-4" onsubmit={verify}>
      <SixDigitInput
        inputId={`${id}-code`}
        label={m.auth_code_label()}
        bind:value={code}
        autocomplete="off"
        required
      />
      {#if error}<p role="alert">{error}</p>{/if}
      <div class="flex flex-wrap justify-end gap-2">
        {@render cancel()}
        <Button
          type="submit"
          variant="solid"
          size="control"
          disabled={code.length !== 6}>{m.auth_confirm()}</Button
        >
      </div>
    </form>
  {:else}
    <form
      class="grid gap-4"
      onsubmit={(event) => {
        event.preventDefault();
        const result = zodEmail.safeParse(normalizeEmail(email));
        if (result.success) void requestCode(result.data);
        else error = m.auth_request_error();
      }}
    >
      <Field
        label={m.auth_email()}
        bind:value={email}
        error={error || undefined}
        inputProps={{
          type: "email",
          required: true,
          autocomplete: "off",
          dir: "ltr",
          oninput: () => (error = ""),
        }}
      />
      <div class="flex flex-wrap justify-end gap-2"
        >{@render cancel()}<Button type="submit" variant="solid" size="control"
          >{m.auth_continue()}</Button
        ></div
      >
    </form>
  {/if}
{:else}
  <dl class="divide-y divide-sky-lighter">
    {@render detail(
      m.settings_username(),
      account.username,
      "username",
      !!account.username,
      m.settings_change_username(),
    )}
    {#if account.email !== undefined || edits}{@render detail(
        m.email_label(),
        account.email,
        "add-email",
        !account.email,
        m.notification_add_email(),
      )}{/if}
    {#if account.maskedPhone !== undefined || edits?.phoneCountries.length}{@render detail(
        m.auth_phone(),
        account.maskedPhone,
        "add-phone",
        !account.maskedPhone,
        m.settings_add_phone(),
      )}{/if}
  </dl>
  {#if !account.username}
    {#if account.retryUsername}
      <p role="status">{m.auth_request_error()}</p>
      <Button
        variant="neutral"
        size="control"
        class="self-start"
        onclick={account.retryUsername}>{m.auth_retry()}</Button
      >
    {:else}
      <p role="status">{m.auth_username_loading()}</p>
    {/if}
  {/if}
{/if}
