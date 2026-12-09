<script lang="ts">
  import { type Snippet, tick } from "svelte";
  import { MediaQuery } from "svelte/reactivity";

  import * as m from "#lib/paraglide/messages.js";
  import { type Locale, locales } from "#lib/paraglide/runtime.js";
  import { afterNavigate } from "$app/navigation";
  import {
    type AccountAction,
    getAccountAction,
    isAccountSettingsUrl,
  } from "$logic/agora/account-settings-url.js";
  import { getDisplayLanguageItems } from "$logic/shared/display-language.js";
  import type { WorkspaceUser } from "$ui/agora/view-types.js";
  import Button from "$ui/shared/button.svelte";
  import Combobox from "$ui/shared/combobox.svelte";
  import DialogBackButton from "$ui/shared/dialog-back-button.svelte";
  import Disclosure from "$ui/shared/disclosure.svelte";
  import Field from "$ui/shared/field.svelte";
  import Icon from "$ui/shared/icon.svelte";
  import { desktopMediaQueries } from "$ui/shared/responsive.js";
  import SettingRow from "$ui/shared/setting-row.svelte";
  import type { SelectItem } from "$ui/shared/view-types.js";

  import AccountAddPhoneDialog from "./account-add-phone-dialog.svelte";
  import AccountDeletionDangerZone from "./account-deletion-danger-zone.svelte";
  import EditorDialog from "./editor-dialog.svelte";
  import type {
    AccountDeletion,
    AccountSettingsPreview,
  } from "./view-types.js";
  import WorkspaceAccountDetails from "./workspace-account-details.svelte";
  import WorkspaceSpokenLanguages from "./workspace-spoken-languages.svelte";

  let {
    dir,
    children,
    locale,
    onLocaleChange,
    preview,
    account,
    deletion,
    accountLocation = false,
    accountAction,
    accountHref,
    onbackToAccount,
    oncloseAccountLocation,
  }: {
    dir: "ltr" | "rtl";
    children: Snippet<
      [(opener: HTMLElement) => void, (opener: HTMLElement) => void]
    >;
    locale: Locale;
    onLocaleChange: (locale: Locale) => void;
    account?: WorkspaceUser;
    deletion: AccountDeletion | undefined;
    accountLocation?: boolean;
    accountAction?: AccountAction;
    accountHref?: (action?: AccountAction) => string;
    onbackToAccount?: (fromPhoneCode?: boolean) => void;
    oncloseAccountLocation?: () => void;
    preview?: {
      account: AccountSettingsPreview;
      onsave: (next: AccountSettingsPreview) => void;
    };
  } = $props();

  // A local settings opening must not follow an identity change or reopen
  // later, even when the workspace returns to the same anonymous state.
  const settingsOwner = $derived(account?.userId ?? deletion);
  const ownerToken = $derived({ owner: settingsOwner });
  let openedFor = $state.raw<typeof ownerToken>();
  let opener: HTMLElement | undefined;
  let draft = $state<AccountSettingsPreview>();
  // Compare only editable account settings. Changing language is immediate.
  const editableSettings = $derived(
    draft &&
      JSON.stringify([
        draft.username,
        draft.subscriptions.map(({ enabled, activities }) => [
          enabled,
          ...activities.map((activity) => activity.enabled),
        ]),
      ]),
  );
  let openingSettings = $state<string>();
  type Section =
    | "language"
    | "account"
    | "email"
    | "delete"
    | (typeof legalDocuments)[number]["id"];
  // Back/Forward can switch account actions without leaving the settings URL.
  const accountPage = $derived(
    accountLocation ? (accountAction ?? "details") : undefined,
  );
  let section = $derived<Section>(accountPage ? "account" : "language");
  const desktop = new MediaQuery(desktopMediaQueries.md);
  let detail = $derived(!!accountPage);
  const mobileIndex = $derived(!desktop.current && !detail);
  const formId = $props.id();
  const privacyHref = "https://www.agoracitizen.app/legal/privacy/";
  const legalDocuments = $derived([
    {
      id: "privacy",
      label: m.settings_privacy_policy(),
      href: privacyHref,
    },
    {
      id: "terms",
      label: m.settings_terms_of_service(),
      href: "https://www.agoracitizen.app/legal/terms/",
    },
    {
      id: "guidelines",
      label: m.settings_community_guidelines(),
      href: "https://www.agoracitizen.app/legal/guidelines/",
    },
  ] as const);
  const activeDocument = $derived(
    legalDocuments.find((policy) => policy.id === section),
  );
  const hasActions = $derived(
    preview !== undefined &&
      draft !== undefined &&
      (section === "account" || section === "email"),
  );
  const navClass =
    "flex min-h-11 cursor-pointer items-center justify-between gap-2 rounded-lg px-3 py-2 text-start text-sm font-medium text-ink-light hover:bg-sky-lighter focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-primary-base aria-[current=location]:bg-sky-lighter aria-[current=location]:text-ink-dark";
  const rowClass =
    "flex min-h-12 w-full items-center justify-between gap-3 rounded-lg px-2 py-3 text-start text-sm font-medium text-ink-dark hover:bg-sky-lightest focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-primary-base";
  const detailTitle = $derived(
    activeDocument?.label ??
      (section === "delete"
        ? deletion?.kind === "guest"
          ? m.account_deletion_danger_zone()
          : m.language_label()
        : section === "email"
          ? m.settings_email_updates()
          : section === "language"
            ? m.language_label()
            : m.settings_account_details()),
  );
  const activeAction = $derived(
    section === "account" &&
      account?.previewActions &&
      (accountAction === "username" ||
        (accountAction === "add-phone" &&
          !account.maskedPhone &&
          account.previewActions.phoneCountries.length) ||
        (accountAction === "add-email" && !account.email))
      ? accountAction
      : undefined,
  );
  const actionTitle = $derived(
    activeAction === "username"
      ? m.settings_change_username()
      : activeAction === "add-email"
        ? m.notification_add_email()
        : m.settings_add_phone(),
  );
  const panelClass =
    "flex min-h-0 min-w-0 flex-col gap-4 md:flex-1 md:overflow-y-auto md:rounded-2xl md:border md:border-sky-lighter md:bg-sky-white md:p-6";
  let returnAction: AccountAction | undefined;
  afterNavigate(({ from, to }) => {
    if (from && to && !isAccountSettingsUrl(to.url)) openedFor = undefined;
    if (
      from &&
      to &&
      isAccountSettingsUrl(from.url) &&
      !isAccountSettingsUrl(to.url) &&
      from.url.pathname === to.url.pathname &&
      opener?.isConnected
    ) {
      void restoreWorkspaceFocus(opener);
    }
    returnAction =
      from && to && isAccountSettingsUrl(to.url) && !getAccountAction(to.url)
        ? getAccountAction(from.url)
        : undefined;
    if (
      to &&
      isAccountSettingsUrl(to.url) &&
      (returnAction || getAccountAction(to.url))
    ) {
      void focusAfterNavigation();
    }
  });
  async function restoreWorkspaceFocus(target: HTMLElement) {
    await tick();
    target.focus({ preventScroll: true });
  }
  async function focusAfterNavigation() {
    await tick();
    focusAccountControl();
  }
  function focusAccountControl() {
    const panel = document.getElementById(formId);
    const target = returnAction
      ? (panel?.querySelector<HTMLElement>(
          `[data-account-action="${returnAction}"]`,
        ) ??
        panel?.querySelector<HTMLElement>(
          `[data-account-value="${returnAction}"]`,
        ))
      : activeAction && panel?.querySelector<HTMLElement>("input");
    target?.focus({ preventScroll: true });
    return !!target;
  }
  async function backToIndex() {
    detail = false;
    await tick();
    document
      .getElementById(`${formId}-${section}`)
      ?.focus({ preventScroll: true });
  }

  function show(trigger: HTMLElement) {
    opener = trigger;
    draft = preview ? $state.snapshot(preview.account) : undefined;
    openingSettings = editableSettings;
    section = draft || account ? "account" : "language";
    detail = false;
    openedFor = ownerToken;
  }

  function submit(event: SubmitEvent) {
    event.preventDefault();
    if (!hasActions || !preview || !draft) return;
    const username = draft.username.trim();
    if (username.length < 2 || username.length > 40) return;
    preview.onsave({ ...$state.snapshot(draft), username });
    openedFor = undefined;
  }
</script>

{@render children(show, (element: HTMLElement) => {
  opener = element;
})}

{#snippet sectionLink(id: Section, label: string)}
  <Button
    variant="unstyled"
    id={`${formId}-${id}`}
    class={desktop.current ? navClass : rowClass}
    aria-current={desktop.current && section === id ? "location" : undefined}
    aria-controls={formId}
    onclick={async () => {
      section = id;
      detail = true;
      if (!desktop.current) {
        await tick();
        document.getElementById(`${formId}-back`)?.focus();
      }
    }}
    >{label}{#if !desktop.current}<Icon
        name="chevronForward"
        size={16}
      />{/if}</Button
  >
{/snippet}

{#snippet actions(requestCancel: () => void)}
  <Button variant="neutral" size="control" onclick={requestCancel}
    >{m.project_create_cancel()}</Button
  >
  <Button
    variant="solid"
    size="control"
    form={formId}
    type="submit"
    disabled={!draft || draft.username.trim().length < 2}
    >{m.conversation_settings_save()}</Button
  >
{/snippet}

{#snippet dangerZone()}
  {#if deletion}
    {#key deletion}<AccountDeletionDangerZone {deletion} {dir} />{/key}
  {/if}
{/snippet}

{#snippet sectionHeading(title: string)}
  {#if desktop.current}<h3
      class="text-lg font-semibold tracking-ui text-ink-darker">{title}</h3
    >{/if}
{/snippet}

{#snippet backButton()}
  <DialogBackButton
    iconOnly
    label={activeAction
      ? m.settings_account_details()
      : m.app_account_settings()}
    id={`${formId}-back`}
    onclick={activeAction && onbackToAccount
      ? () => {
          onbackToAccount();
        }
      : backToIndex}
  />
{/snippet}

{#snippet languageControl()}
  <Combobox
    type="single"
    {dir}
    label={m.settings_display_language()}
    placeholder={m.selector_search()}
    items={getDisplayLanguageItems({ displayLocale: locale, codes: locales })}
    value={locale}
    onValueChange={(next: Locale | undefined) => {
      if (next !== undefined) onLocaleChange(next);
    }}
  >
    {#snippet itemLabel(item: SelectItem<Locale>)}
      <bdi lang={item.value} class="self-start">{item.label}</bdi>
    {/snippet}
  </Combobox>
{/snippet}

{#if activeAction === "add-phone" && account?.previewActions && onbackToAccount}
  {#key account.previewActions}<AccountAddPhoneDialog
      {dir}
      countries={account.previewActions.phoneCountries}
      addPhone={account.previewActions.addPhone}
      onreturn={onbackToAccount}
    />{/key}
{:else}
  <EditorDialog
    bind:open={
      () => openedFor === ownerToken || accountLocation,
      (next: boolean) => {
        if (!next && accountLocation) oncloseAccountLocation?.();
        openedFor = next ? ownerToken : undefined;
      }
    }
    dirty={editableSettings !== openingSettings}
    dismissPolicy="close"
    {dir}
    variant={desktop.current ? "settings" : "auth"}
    title={desktop.current || mobileIndex
      ? m.app_account_settings()
      : activeAction
        ? actionTitle
        : detailTitle}
    backAction={!desktop.current && detail ? backButton : undefined}
    description={desktop.current ? m.settings_description() : undefined}
    closeLabel={m.workspace_dialog_close()}
    footer={hasActions && !mobileIndex ? actions : undefined}
    contentProps={{
      onOpenAutoFocus(event: Event) {
        if (accountLocation && focusAccountControl()) event.preventDefault();
      },
      onCloseAutoFocus(event: Event) {
        if (!accountAction && opener?.isConnected) {
          event.preventDefault();
          opener.focus({ preventScroll: true });
        }
      },
    }}
  >
    <div class={desktop.current ? "flex h-full min-h-0 gap-6" : "min-w-0"}>
      {#if desktop.current || mobileIndex}
        <nav
          aria-label={m.app_account_settings()}
          class={desktop.current
            ? "flex w-48 shrink-0 flex-col overflow-y-auto"
            : "flex flex-col gap-1"}
        >
          {#if draft !== undefined || account !== undefined}{@render sectionLink(
              "account",
              m.settings_account_details(),
            )}{/if}
          {#if desktop.current || account?.spokenLanguages !== undefined || draft !== undefined}
            {@render sectionLink("language", m.language_label())}
          {:else}
            <div class="py-2">{@render languageControl()}</div>
          {/if}
          {#if draft}{@render sectionLink(
              "email",
              m.settings_email_updates(),
            )}{/if}
          <hr class="col-span-full my-2 border-sky-lighter" />
          {#each legalDocuments as policy (policy.id)}
            {#if desktop.current}
              {@render sectionLink(policy.id, policy.label)}
            {:else}
              <Button
                variant="unstyled"
                href={policy.href}
                target="_blank"
                rel="noopener noreferrer"
                class={rowClass}
              >
                {policy.label}<span
                  class="
                    icon-[lucide--external-link] size-4 shrink-0 text-ink-light
                  "
                  aria-hidden="true"
                ></span>
              </Button>
            {/if}
          {/each}
          <Button
            variant="unstyled"
            class={desktop.current ? navClass : rowClass}
            href="https://www.agoracitizen.app/conversation/nRAynpw"
            target="_blank"
            rel="noopener noreferrer"
          >
            {m.settings_product_roadmap()}
            <span
              class="icon-[lucide--external-link] size-4 shrink-0"
              aria-hidden="true"
            ></span>
          </Button>
          {#if deletion?.kind === "guest"}
            <hr class="col-span-full my-2 border-sky-lighter" />
            {@render sectionLink("delete", m.account_deletion_danger_zone())}
          {/if}
        </nav>
      {/if}
      {#if !mobileIndex && section === "account" && account && accountHref && onbackToAccount}
        <section id={formId} class={panelClass}>
          {#if desktop.current && activeAction}
            <DialogBackButton
              label={m.settings_account_details()}
              onclick={() => {
                onbackToAccount();
              }}
            />
          {/if}
          {@render sectionHeading(
            activeAction ? actionTitle : m.settings_account_details(),
          )}
          {#key [account.previewActions, activeAction]}<WorkspaceAccountDetails
              {account}
              action={activeAction}
              href={accountHref}
              onback={() => {
                onbackToAccount();
              }}
            />{/key}
          {#if !activeAction}{@render dangerZone()}{/if}
        </section>
      {:else if !mobileIndex && section === "delete" && deletion?.kind === "guest"}
        <section id={formId} class={panelClass}>
          {@render dangerZone()}
        </section>
      {:else if !mobileIndex}
        <form id={formId} class={panelClass} onsubmit={submit}>
          {#if activeDocument}
            {@render sectionHeading(activeDocument.label)}
            <Button
              variant="neutral"
              size="control"
              class="self-start"
              href={activeDocument.href}
              target="_blank"
              rel="noopener noreferrer">{m.settings_read_published()}</Button
            >
          {:else if section === "account" && draft}
            {@render sectionHeading(m.settings_account_details())}
            <Field
              label={m.email_label()}
              labelSize="base"
              value={draft.email}
              readonly
              inputProps={{ type: "email" }}
            />
            <Field
              label={m.settings_username()}
              labelSize="base"
              bind:value={draft.username}
              inputProps={{
                required: true,
                minlength: 2,
                maxlength: 40,
                autocomplete: "username",
              }}
            />
            {@render dangerZone()}
          {:else if section === "email" && draft}
            {@render sectionHeading(m.settings_email_updates())}
            {#each draft.subscriptions as subscription (subscription.projectSlug)}
              <section class="rounded-xl border border-sky-lighter p-3">
                <SettingRow
                  title={m.settings_project_updates({
                    project: subscription.projectTitle,
                  })}
                  description=""
                  icon="mail"
                  bind:checked={
                    () =>
                      subscription.activities.length
                        ? subscription.activities.some(
                            (activity) => activity.enabled,
                          )
                        : subscription.enabled,
                    (enabled: boolean) => {
                      subscription.enabled = enabled;
                      for (const activity of subscription.activities)
                        activity.enabled = enabled;
                    }
                  }
                />
                {#if subscription.activities.length}
                  <Disclosure label={subscription.projectTitle}>
                    <div class="grid gap-2 ps-3">
                      {#each subscription.activities as activity (activity.id)}
                        <SettingRow
                          title={activity.title}
                          icon="mail"
                          description=""
                          bind:checked={activity.enabled}
                        />
                      {/each}
                    </div>
                  </Disclosure>
                {/if}
              </section>
            {:else}
              <p>{m.settings_email_empty()}</p>
            {/each}
          {:else}
            {@render sectionHeading(m.language_label())}
            <div class="w-full max-w-md min-w-0">
              {@render languageControl()}
            </div>
            {#if account?.spokenLanguages}
              <div class="w-full max-w-md min-w-0">
                {#key account.spokenLanguages.userId}<WorkspaceSpokenLanguages
                    preferences={account.spokenLanguages}
                    {locale}
                    {dir}
                  />{/key}
              </div>
            {/if}
          {/if}
        </form>
      {/if}
    </div>
  </EditorDialog>
{/if}
