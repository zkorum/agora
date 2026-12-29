<script lang="ts">
  import { createQuery, useQueryClient } from "@tanstack/svelte-query";

  import type { AccountCredential } from "#lib/api/account-credential.js";
  import { hasHttpStatus } from "#lib/api/api-request-error.js";
  import { phonePolicyOptions } from "#lib/api/phone-sign-in.js";
  import { safeReadRetry, showReadRetry } from "#lib/api/safe-read-retry.js";
  import * as m from "#lib/paraglide/messages.js";
  import type { AccountAction } from "$logic/agora/account-settings-url.js";
  import Button from "$ui/shared/button.svelte";
  import LoadingStatus from "$ui/shared/loading-status.svelte";
  import ReadRetry from "$ui/shared/read-retry.svelte";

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
      refetchOnReconnect: true,
      staleTime: 30_000,
      gcTime: 60_000,
    };
  });
  const contactDetails = $derived(
    hasHttpStatus(contacts.error, 401) || hasHttpStatus(contacts.error, 403)
      ? undefined
      : contacts.data,
  );
  const needsPolicy = $derived(contactDetails && !contactDetails.maskedPhone);
  const recovery = $derived.by(() => {
    const failures: { message: string; loading: boolean; retry: () => void }[] =
      [];
    if (account.retryUsername)
      failures.push({
        message: m.account_username_load_failed(),
        loading: account.usernameFetching,
        retry: account.retryUsername,
      });
    if (showReadRetry(contacts))
      failures.push({
        message: m.account_contacts_load_failed(),
        loading: contacts.isFetching,
        retry: () => void contacts.refetch({ cancelRefetch: false }),
      });
    if (needsPolicy && showReadRetry(policy))
      failures.push({
        message: m.auth_phone_policy_load_failed(),
        loading: policy.isFetching,
        retry: () => void policy.refetch({ cancelRefetch: false }),
      });
    if (!failures.length) return undefined;
    if (failures.length === 1) return failures[0];
    return {
      message: m.account_details_load_failed(),
      loading: failures.some((failure) => failure.loading),
      retry() {
        for (const failure of failures) failure.retry();
      },
    };
  });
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
      grid gap-1 py-3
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

{#snippet listLink(target: "sessions" | "reports", label: string)}
  <Button
    href={href(target)}
    data-account-action={target}
    variant="unstyled"
    class="
      flex min-h-12 w-full items-center justify-between gap-3 py-3 text-start
      text-base font-semibold wrap-anywhere text-ink-dark
      hover:bg-sky-lightest
      focus-visible:outline-2 focus-visible:-outline-offset-2
      focus-visible:outline-primary-base
    "
  >
    {label}
    <span
      class="
        icon-[lucide--chevron-right] size-5 shrink-0 text-ink-light
        rtl:rotate-180
      "
      aria-hidden="true"
    ></span>
  </Button>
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
  {#if recovery}
    <ReadRetry {...recovery} />
  {:else if contacts.isLoading || (needsPolicy && policy.isLoading)}
    <LoadingStatus label={m.selector_loading()} />
  {:else if !account.username}
    <LoadingStatus label={m.auth_username_loading()} />
  {/if}
  {#if !!account.username || !!contactDetails}
    <dl class="divide-y divide-sky-lighter" aria-busy={contacts.isLoading}>
      {#if account.username}{@render detail(
          m.settings_username(),
          account.username,
          "username",
          true,
          m.settings_change_username(),
        )}{/if}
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
  {/if}
  <div class="divide-y divide-sky-lighter border-y border-sky-lighter">
    {@render listLink("sessions", m.sessions_title())}
    {@render listLink("reports", m.abuse_history())}
  </div>
{/if}
