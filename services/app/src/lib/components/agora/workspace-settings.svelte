<script lang="ts">
  import { type Snippet, tick } from "svelte";
  import { MediaQuery } from "svelte/reactivity";

  import * as m from "#lib/paraglide/messages.js";
  import { type Locale, locales } from "#lib/paraglide/runtime.js";
  import { afterNavigate, beforeNavigate } from "$app/navigation";
  import {
    type AccountAction,
    getAccountAction,
    isAccountSettingsUrl,
  } from "$logic/agora/account-settings-url.js";
  import { getDisplayLanguageItems } from "$logic/shared/display-language.js";
  import Button from "$ui/shared/button.svelte";
  import Combobox from "$ui/shared/combobox.svelte";
  import DialogBackButton from "$ui/shared/dialog-back-button.svelte";
  import Icon from "$ui/shared/icon.svelte";
  import { desktopMediaQueries } from "$ui/shared/responsive.js";
  import type { SelectItem } from "$ui/shared/view-types.js";

  import AccountDeletionDangerZone from "./account-deletion-danger-zone.svelte";
  import AccountSessions from "./account-sessions.svelte";
  import AiUsage from "./ai-usage.svelte";
  import EditorDialog from "./editor-dialog.svelte";
  import EmailSubscriptions from "./email-subscriptions.svelte";
  import MyAbuseReports from "./my-abuse-reports.svelte";
  import type { AccountDeletion, AccountSettingsUser } from "./view-types.js";
  import WorkspaceAccountDetails from "./workspace-account-details.svelte";
  import WorkspaceSpokenLanguages from "./workspace-spoken-languages.svelte";

  let {
    dir,
    children,
    locale,
    onLocaleChange,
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
    account?: AccountSettingsUser;
    deletion: AccountDeletion | undefined;
    accountLocation?: boolean;
    accountAction?: AccountAction;
    accountHref?: (action?: AccountAction) => string;
    onbackToAccount?: (fromPhoneCode?: boolean) => void;
    oncloseAccountLocation?: () => void;
  } = $props();

  // A local settings opening must not follow an identity change or reopen
  // later, even when the workspace returns to the same anonymous state.
  const settingsOwner = $derived(account?.userId ?? deletion);
  const ownerToken = $derived({ owner: settingsOwner });
  let openedFor = $state.raw<typeof ownerToken>();
  let opener: HTMLElement | undefined;
  type Section =
    | "language"
    | "account"
    | "email"
    | "ai-usage"
    | "delete"
    | (typeof legalDocuments)[number]["id"];
  // Back/Forward can switch account actions without leaving the settings URL.
  const accountPage = $derived(
    accountLocation ? (accountAction ?? "details") : undefined,
  );
  let section = $derived<Section>(
    accountPage === "ai-usage"
      ? "ai-usage"
      : accountPage
        ? "account"
        : "language",
  );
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
  const navClass =
    "flex min-h-11 cursor-pointer items-center justify-between gap-2 rounded-lg px-3 py-2 text-start text-sm font-medium text-ink-light hover:bg-sky-lighter focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-primary-base aria-[current=location]:bg-sky-lighter aria-[current=location]:text-ink-dark";
  const rowClass =
    "flex min-h-12 w-full items-center justify-between gap-3 rounded-lg px-2 py-3 text-start text-sm font-medium text-ink-dark hover:bg-sky-lightest focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-primary-base";
  const detailTitle = $derived(
    activeDocument?.label ??
      (section === "ai-usage"
        ? m.settings_ai_usage()
        : section === "delete"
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
    section === "account" && account && accountAction !== "ai-usage"
      ? accountAction
      : undefined,
  );
  const sessionsPage = $derived(activeAction === "sessions");
  const actionTitle = $derived(
    sessionsPage
      ? m.sessions_title()
      : activeAction === "username"
        ? m.settings_change_username()
        : activeAction === "add-email"
          ? m.notification_add_email()
          : m.settings_add_phone(),
  );
  const panelClass =
    "flex min-h-0 min-w-0 flex-col gap-4 md:flex-1 md:overflow-y-auto md:rounded-2xl md:border md:border-sky-lighter md:bg-sky-white md:p-6";
  let returnAction: AccountAction | undefined;
  let verifyingForUpdates: typeof ownerToken | undefined;
  let compact = $state(false);
  let accountScroll = 0;
  function scrollBody(panel: HTMLElement) {
    return panel.closest<HTMLElement>("[data-dialog-scroll-body]");
  }
  beforeNavigate(({ from, to }) => {
    if (
      !from ||
      !to ||
      !isAccountSettingsUrl(from.url) ||
      getAccountAction(to.url) !== "sessions"
    )
      return;
    const panel = document.getElementById(formId);
    if (panel)
      accountScroll =
        (desktop.current ? panel : scrollBody(panel))?.scrollTop ?? 0;
  });
  function watchSessionHeading(heading: HTMLElement) {
    const body = scrollBody(heading);
    if (!body) return;
    body.scrollTop = 0;
    const update = () => {
      compact =
        heading.getBoundingClientRect().bottom <=
        body.getBoundingClientRect().top;
    };
    update();
    body.addEventListener("scroll", update);
    return () => {
      body.removeEventListener("scroll", update);
    };
  }
  function scrollSessionsToTop() {
    const panel = document.getElementById(formId);
    if (panel) scrollBody(panel)?.scrollTo({ top: 0 });
  }
  let detailsPanel = $state<{ backFromCode(): boolean }>();
  function backFromAction() {
    if (!detailsPanel?.backFromCode()) onbackToAccount?.();
  }
  afterNavigate(({ from, to }) => {
    if (
      from &&
      getAccountAction(from.url) === "add-email" &&
      to &&
      getAccountAction(to.url) !== "add-email"
    ) {
      if (
        verifyingForUpdates === ownerToken &&
        isAccountSettingsUrl(to.url) &&
        !getAccountAction(to.url)
      ) {
        section = "email";
        detail = true;
      }
      verifyingForUpdates = undefined;
    }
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
    if (panel && section === "ai-usage") {
      panel.focus({ preventScroll: true });
      return true;
    }
    if (panel && returnAction === "sessions") {
      const body = desktop.current ? panel : scrollBody(panel);
      if (body) body.scrollTop = accountScroll;
    }
    const target = returnAction
      ? (panel?.querySelector<HTMLElement>(
          `[data-account-action="${returnAction}"]`,
        ) ??
        panel?.querySelector<HTMLElement>(
          `[data-account-value="${returnAction}"]`,
        ))
      : activeAction &&
        panel?.querySelector<HTMLElement>(sessionsPage ? "h3" : "input");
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
    section = account ? "account" : "language";
    detail = false;
    openedFor = ownerToken;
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

{#snippet sessionsHeader()}
  <div class="flex min-w-0 flex-1 items-center gap-2">
    <DialogBackButton
      iconOnly={compact}
      label={m.settings_account_details()}
      onclick={backFromAction}
    />
    {#if compact}
      <Button
        variant="unstyled"
        class="min-w-0 truncate font-semibold text-ink-dark"
        title={m.app_nav_scroll_to_top()}
        onclick={scrollSessionsToTop}
      >
        {m.sessions_title()}
      </Button>
    {/if}
  </div>
{/snippet}

{#snippet backButton()}
  <DialogBackButton
    iconOnly
    label={activeAction
      ? m.settings_account_details()
      : m.app_account_settings()}
    id={`${formId}-back`}
    onclick={activeAction && onbackToAccount ? backFromAction : backToIndex}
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

<!-- The AI usage link can be followed from an open statement editor.
     Mount the Settings portal after it so the editor stays underneath. -->
{#key accountPage === "ai-usage"}
  <EditorDialog
    bind:open={
      () => openedFor === ownerToken || (accountLocation && !!account),
      (next: boolean) => {
        if (!next && accountLocation) oncloseAccountLocation?.();
        openedFor = next ? ownerToken : undefined;
      }
    }
    dirty={false}
    dismissPolicy="close"
    {dir}
    variant={desktop.current && !sessionsPage ? "settings" : "auth"}
    headerSummary={sessionsPage ? sessionsHeader : undefined}
    title={sessionsPage
      ? actionTitle
      : desktop.current || mobileIndex
        ? m.app_account_settings()
        : activeAction
          ? actionTitle
          : detailTitle}
    backAction={!sessionsPage && !desktop.current && detail
      ? backButton
      : undefined}
    description={desktop.current && !sessionsPage
      ? m.settings_description()
      : undefined}
    closeLabel={m.workspace_dialog_close()}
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
    {#if sessionsPage && account}
      <section id={formId} class="grid min-w-0 gap-5">
        <h3
          tabindex="-1"
          class="text-lg font-semibold text-ink-darker"
          {@attach watchSessionHeading}>{actionTitle}</h3
        >
        {#key account.userId}
          <AccountSessions
            userId={account.userId}
            client={account.settingsClient}
            actions={account.sessionActions}
            {dir}
          />
        {/key}
      </section>
    {:else}
      <div class={desktop.current ? "flex h-full min-h-0 gap-6" : "min-w-0"}>
        {#if desktop.current || mobileIndex}
          <nav
            aria-label={m.app_account_settings()}
            class={desktop.current
              ? "flex w-48 shrink-0 flex-col overflow-y-auto"
              : "flex flex-col gap-1"}
          >
            {#if account}{@render sectionLink(
                "account",
                m.settings_account_details(),
              )}{/if}
            {#if desktop.current || account}
              {@render sectionLink("language", m.language_label())}
            {:else}
              <div class="py-2">{@render languageControl()}</div>
            {/if}
            {#if account}{@render sectionLink(
                "email",
                m.settings_email_updates(),
              )}{/if}
            {#if account}{@render sectionLink(
                "ai-usage",
                m.settings_ai_usage(),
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
                      icon-[lucide--external-link] size-4 shrink-0
                      text-ink-light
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
                onclick={backFromAction}
              />
            {/if}
            {@render sectionHeading(
              activeAction ? actionTitle : m.settings_account_details(),
            )}
            {#key account.userId}<WorkspaceAccountDetails
                bind:this={detailsPanel}
                {dir}
                {account}
                action={activeAction}
                href={accountHref}
                onback={onbackToAccount}
              />{/key}
            {#if !activeAction}
              {#key account.userId}<MyAbuseReports
                  userId={account.userId}
                  client={account.settingsClient}
                />{/key}
              {@render dangerZone()}
            {/if}
          </section>
        {:else if !mobileIndex && section === "ai-usage" && account}
          <section
            id={formId}
            tabindex="-1"
            aria-label={m.settings_ai_usage()}
            class={panelClass}
          >
            {@render sectionHeading(m.settings_ai_usage())}
            {#key account.userId}<AiUsage {account} />{/key}
          </section>
        {:else if !mobileIndex && section === "delete" && deletion?.kind === "guest"}
          <section id={formId} class={panelClass}>
            {@render dangerZone()}
          </section>
        {:else if !mobileIndex}
          <section id={formId} class={panelClass}>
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
            {:else if section === "email" && account}
              {#key account.userId}
                <EmailSubscriptions
                  client={account.settingsClient}
                  userId={account.userId}
                  target={{ kind: "account" }}
                  verifyHref={accountHref?.("add-email")}
                  onverify={() => {
                    verifyingForUpdates = ownerToken;
                  }}
                />
              {/key}
            {:else}
              {@render sectionHeading(m.language_label())}
              <div class="w-full max-w-md min-w-0">
                {@render languageControl()}
              </div>
              {#if account}
                <div class="w-full max-w-md min-w-0">
                  {#key account.spokenLanguages.userId}<WorkspaceSpokenLanguages
                      preferences={account.spokenLanguages}
                      {locale}
                      {dir}
                    />{/key}
                </div>
              {/if}
            {/if}
          </section>
        {/if}
      </div>
    {/if}
  </EditorDialog>
{/key}
