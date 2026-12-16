<script lang="ts">
  import { createQuery, useQueryClient } from "@tanstack/svelte-query";

  import type { AccountCredential } from "#lib/api/account-credential.js";
  import { hasHttpStatus } from "#lib/api/api-request-error.js";
  import { phonePolicyOptions } from "#lib/api/phone-sign-in.js";
  import { safeReadRetry } from "#lib/api/safe-read-retry.js";
  import * as m from "#lib/paraglide/messages.js";
  import type { AccountAction } from "$logic/agora/account-settings-url.js";
  import Button from "$ui/shared/button.svelte";

  import AccountCredentialForm from "./account-credential-form.svelte";
  import AccountUsernameForm from "./account-username-form.svelte";
  import type { AccountSettingsUser } from "./view-types.js";

  let {
    account,
    dir,
    action,
    href,
    onback,
  }: {
    account: AccountSettingsUser;
    dir: "ltr" | "rtl";
    action: AccountAction | undefined;
    href: (action: AccountAction) => string;
    onback: (fromCode?: boolean) => void;
  } = $props();
  const queryClient = useQueryClient();
  const policy = createQuery(() =>
    phonePolicyOptions({ client: account.settingsClient }),
  );
  const countries = $derived(
    policy.data?.mode === "enabled"
      ? policy.data.countryPolicy.registrationCountries
      : [],
  );
  const contacts = createQuery(() => {
    const read = account.readContacts;
    return {
      queryKey: ["account-contacts", account.userId],
      queryFn: ({ signal }) => read(signal),
      ...safeReadRetry,
      staleTime: 30_000,
      gcTime: 60_000,
    };
  });
  const contactDetails = $derived(
    hasHttpStatus(contacts.error, 401) || hasHttpStatus(contacts.error, 403)
      ? undefined
      : contacts.data,
  );
  let credentialForm = $state<{ enteringCode(): boolean }>();
  export function enteringCode() {
    return credentialForm?.enteringCode() ?? false;
  }
  function attached(target: AccountCredential) {
    const key = ["account-contacts", account.userId];
    void queryClient.cancelQueries({ queryKey: key });
    const saved =
      target.method === "email"
        ? { email: target.email }
        : {
            maskedPhone: `+${target.phone.defaultCallingCode} ******${target.phone.phoneNumber.slice(-2)}`,
          };
    queryClient.setQueryData(key, { ...contactDetails, ...saved });
    void queryClient.invalidateQueries({ queryKey: key });
    if (target.method === "email")
      void queryClient.invalidateQueries({
        queryKey: ["email-settings", account.userId],
      });
  }
</script>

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
      {#if enabled}<Button
          href={href(edit)}
          data-account-action={edit}
          variant="neutral"
          size="control"
          class="min-h-11">{editLabel}</Button
        >{/if}
    </dd>
  </div>
{/snippet}

{#if action === "username" && account.username}
  <AccountUsernameForm {account} initial={account.username} {onback} />
{:else if contactDetails && ((action === "add-email" && !contactDetails.email) || (action === "add-phone" && !contactDetails.maskedPhone && countries.length))}
  {#key action}<AccountCredentialForm
      bind:this={credentialForm}
      {account}
      {dir}
      {countries}
      method={action === "add-email" ? "email" : "phone"}
      onreturn={onback}
      onattached={attached}
    />{/key}
{:else}
  <dl class="divide-y divide-sky-lighter" aria-busy={contacts.isLoading}>
    {@render detail(
      m.settings_username(),
      account.username,
      "username",
      !!account.username,
      m.settings_change_username(),
    )}
    {#if contactDetails}{@render detail(
        m.email_label(),
        contactDetails.email,
        "add-email",
        !contactDetails.email,
        m.notification_add_email(),
      )}{/if}
    {#if contactDetails && (contactDetails.maskedPhone !== undefined || countries.length)}{@render detail(
        m.auth_phone(),
        contactDetails.maskedPhone,
        "add-phone",
        !contactDetails.maskedPhone,
        m.settings_add_phone(),
      )}{/if}
  </dl>
  <Button
    href={href("sessions")}
    data-account-action="sessions"
    variant="unstyled"
    class="
      flex min-h-12 w-full items-center justify-between gap-3 border-t
      border-sky-lighter py-4 text-start text-base font-semibold text-ink-dark
      hover:text-primary-base
    "
  >
    {m.sessions_title()}
    <span
      class="
        icon-[lucide--chevron-right] size-5
        rtl:rotate-180
      "
      aria-hidden="true"
    ></span>
  </Button>
  {#if contacts.isLoading || (!contactDetails?.maskedPhone && policy.isLoading)}
    <p role="status">{m.selector_loading()}</p>
  {/if}
  {#if !contactDetails?.maskedPhone && policy.isError}
    <p role="status">{m.auth_request_error()}</p>
    <Button
      variant="neutral"
      size="control"
      onclick={() => void policy.refetch()}>{m.auth_retry()}</Button
    >
  {/if}
  {#if contacts.isError}
    <p role="status">{m.auth_request_error()}</p>
    <Button
      variant="neutral"
      size="control"
      class="self-start"
      disabled={contacts.isFetching}
      onclick={() => void contacts.refetch()}>{m.auth_retry()}</Button
    >
  {/if}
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
