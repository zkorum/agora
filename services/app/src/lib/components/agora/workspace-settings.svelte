<script lang="ts">
  import { useQueryClient } from "@tanstack/svelte-query";
  import { type Snippet, tick } from "svelte";
  import { MediaQuery } from "svelte/reactivity";

  import { sessionKey } from "#lib/api/session-context.js";
  import * as m from "#lib/paraglide/messages.js";
  import {
    type Locale,
    locales,
    localizeHref,
  } from "#lib/paraglide/runtime.js";
  import { afterNavigate, beforeNavigate, snapshot } from "$app/navigation";
  import { navigating, page } from "$app/state";
  import {
    type AccountAction,
    getAccountAction,
    isAccountListAction,
    isAccountSettingsUrl,
  } from "$logic/agora/account-settings-url.js";
  import { getDisplayLanguageItems } from "$logic/shared/display-language.js";
  import { getWorkspaceProjects } from "$state/agora/workspace-projects.svelte.js";
  import Button from "$ui/shared/button.svelte";
  import Combobox from "$ui/shared/combobox.svelte";
  import Dialog from "$ui/shared/dialog.svelte";
  import DialogBackButton from "$ui/shared/dialog-back-button.svelte";
  import Icon from "$ui/shared/icon.svelte";
  import { newTabTarget } from "$ui/shared/link-target.js";
  import { desktopMediaQueries } from "$ui/shared/responsive.js";
  import type { SelectItem } from "$ui/shared/view-types.js";

  import AccountDeletionDangerZone from "./account-deletion-danger-zone.svelte";
  import AccountSessions from "./account-sessions.svelte";
  import { aiUsageDialogHost } from "./ai-allowance-notice.js";
  import AiUsage from "./ai-usage.svelte";
  import EditorDialog from "./editor-dialog.svelte";
  import EmailSubscriptions from "./email-subscriptions.svelte";
  import MyAbuseReports from "./my-abuse-reports.svelte";
  import { getProjectManagementSession } from "./project-management-session.js";
  import type { AccountDeletion, AccountSettingsUser } from "./view-types.js";
  import WorkspaceAccountDetails from "./workspace-account-details.svelte";
  import { workspaceFocusTarget } from "./workspace-focus.js";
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
    fromEmailUpdates = false,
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
    fromEmailUpdates?: boolean;
    accountHref?: (action?: AccountAction) => string;
    onbackToAccount?: (options: {
      fromPhoneCode: boolean;
      fromLocalDesktopSettings: boolean;
    }) => void;
    oncloseAccountLocation?: () => void;
  } = $props();

  const settingsOwner = $derived(account?.userId ?? deletion);
  const usageHost = aiUsageDialogHost.provide();
  const ownerToken = $derived({ owner: settingsOwner });
  let openedFor = $state.raw<typeof ownerToken>();
  let opener: HTMLElement | undefined;
  type Section =
    "language" | "account" | "email-updates" | "ai-usage" | "delete" | "legal";
  // Back/Forward can switch account actions without leaving the settings URL.
  const accountPage = $derived(
    accountLocation ? (accountAction ?? "details") : undefined,
  );
  let section = $derived<Section>(
    accountPage === "ai-usage" || accountPage === "email-updates"
      ? accountPage
      : accountPage
        ? "account"
        : "language",
  );
  const desktop = new MediaQuery(desktopMediaQueries.md);
  let detail = $derived<"routed" | "local" | "restored" | undefined>(
    accountPage ? "routed" : undefined,
  );
  const mobileIndex = $derived(!desktop.current && !detail);
  const formId = $props.id();
  const target = $derived(newTabTarget());
  const trailingIcon = $derived(
    target
      ? "icon-[lucide--external-link] size-4 shrink-0 text-ink-light"
      : undefined,
  );
  const legalLinks = $derived([
    {
      label: m.legal_and_privacy(),
      href: localizeHref("/legal"),
    },
    {
      label: m.settings_privacy_policy(),
      href: localizeHref("/legal/privacy"),
    },
    {
      label: m.settings_terms_of_service(),
      href: localizeHref("/legal/terms"),
    },
    {
      label: m.settings_community_guidelines(),
      href: localizeHref("/legal/guidelines"),
    },
  ]);
  const workspace = getWorkspaceProjects();
  const session = getProjectManagementSession();
  const cache = useQueryClient();
  const legalReturn = [...sessionKey, "workspace-settings-legal"];
  function legalReturnKey(token: string) {
    const { accountStatus, userId } = workspace.participantSession.owner;
    return [...legalReturn, accountStatus, userId, token];
  }
  let pendingLegal = $state<string>();
  let legalOpener: string | undefined;
  snapshot({
    id: "workspace-settings-legal",
    capture() {
      if (
        openedFor !== ownerToken ||
        section !== "legal" ||
        mobileIndex ||
        accountLocation
      )
        return;
      const destination = navigating.to?.url.pathname ?? legalOpener;
      const link = legalLinks.find(({ href }) => href === destination);
      if (!link) return;
      const token = crypto.randomUUID();
      cache.removeQueries({ queryKey: legalReturn });
      cache.getQueryCache().build(cache, {
        queryKey: legalReturnKey(token),
        initialData: link.href,
        gcTime: Infinity,
      });
      return token;
    },
    restore(saved) {
      pendingLegal = saved;
    },
    reset() {
      pendingLegal = undefined;
    },
  });
  function restoreLegal() {
    if (!pendingLegal || session.identityStatus === "checking") return;
    const href = cache.getQueryData<string>(legalReturnKey(pendingLegal));
    pendingLegal = undefined;
    cache.removeQueries({ queryKey: legalReturn });
    if (!href || session.identityStatus !== "ready" || accountLocation) return;
    opener =
      document.querySelector<HTMLElement>(
        "[data-workspace-settings-control]",
      ) ?? undefined;
    legalOpener = href;
    section = "legal";
    detail = "restored";
    openedFor = ownerToken;
  }
  $effect(restoreLegal);
  const navClass =
    "flex min-h-11 cursor-pointer items-center justify-between gap-2 rounded-lg px-3 py-2 text-start text-sm font-medium text-ink-light hover:bg-sky-lighter focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-primary-base aria-[current=location]:bg-sky-lighter aria-[current=location]:text-ink-dark";
  const rowClass =
    "flex min-h-12 w-full items-center justify-between gap-3 rounded-lg px-2 py-3 text-start text-sm font-medium text-ink-dark hover:bg-sky-lightest focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-primary-base";
  const detailTitle = $derived.by(() => {
    if (section === "legal") return m.legal_and_privacy();
    if (section === "ai-usage") return m.settings_ai_usage();
    if (section === "email-updates") return m.settings_email_updates();
    if (section === "account") return m.settings_account_details();
    if (section === "delete" && deletion?.kind === "guest")
      return m.account_deletion_danger_zone();
    return m.language_label();
  });
  const activeAction = $derived(
    section === "account" &&
      account &&
      accountAction !== "ai-usage" &&
      accountAction !== "email-updates"
      ? accountAction
      : undefined,
  );
  const accountListPage = $derived(isAccountListAction(activeAction));
  let detailsPanel = $state<{ enteringCode(): boolean }>();
  const enteringCode = $derived(detailsPanel?.enteringCode());
  const hasBack = $derived(!!activeAction || (!desktop.current && !!detail));
  const actionTitle = $derived.by(() => {
    if (enteringCode) return m.auth_code_title();
    if (activeAction === "sessions") return m.sessions_title();
    if (activeAction === "reports") return m.abuse_history();
    if (activeAction === "username") return m.settings_change_username();
    if (activeAction === "add-email") return m.notification_add_email();
    return m.settings_add_phone();
  });
  const panelClass =
    "flex min-h-0 min-w-0 flex-col gap-4 md:flex-1 md:overflow-y-auto md:rounded-2xl md:border md:border-sky-lighter md:bg-sky-white md:p-6";
  let returnAction: AccountAction | undefined;
  let verifyingForUpdates = $state.raw<typeof ownerToken>();
  const backLabel = $derived.by(() => {
    if (!activeAction) return m.app_account_settings();
    if (enteringCode)
      return activeAction === "add-email"
        ? m.notification_add_email()
        : m.settings_add_phone();
    return activeAction === "add-email" &&
      (fromEmailUpdates || verifyingForUpdates === ownerToken)
      ? m.settings_email_updates()
      : m.settings_account_details();
  });
  let accountScroll = 0;
  function scrollBody(panel: HTMLElement) {
    return panel.closest<HTMLElement>("[data-dialog-scroll-body]");
  }
  beforeNavigate(({ from, to }) => {
    if (
      to &&
      getAccountAction(to.url) === "add-email" &&
      from &&
      getAccountAction(from.url) !== "add-email"
    ) {
      verifyingForUpdates =
        section === "email-updates" &&
        (openedFor === ownerToken || accountLocation) &&
        to.url.href === accountHref?.("add-email")
          ? ownerToken
          : undefined;
    }
    if (
      !to ||
      section !== "account" ||
      activeAction ||
      !isAccountListAction(getAccountAction(to.url))
    )
      return;
    const panel = document.getElementById(formId);
    if (panel)
      accountScroll =
        (desktop.current ? panel : scrollBody(panel))?.scrollTop ?? 0;
  });
  function backToAccount(fromPhoneCode = false) {
    onbackToAccount?.({
      fromPhoneCode,
      fromLocalDesktopSettings:
        openedFor === ownerToken &&
        desktop.current &&
        (accountListPage ||
          (activeAction === "add-email" && verifyingForUpdates === ownerToken)),
    });
  }
  function back() {
    if (activeAction && onbackToAccount) {
      if (enteringCode) history.back();
      else backToAccount(!!page.state.accountPhoneCode);
    } else if (accountLocation && openedFor === ownerToken) {
      oncloseAccountLocation?.();
    } else void backToIndex();
  }
  afterNavigate(({ from, to, shallow }) => {
    if (shallow) return;
    const returningToUpdates =
      from &&
      getAccountAction(from.url) === "add-email" &&
      verifyingForUpdates === ownerToken;
    if (to && getAccountAction(to.url) !== "add-email") {
      if (
        returningToUpdates &&
        isAccountSettingsUrl(to.url) &&
        !getAccountAction(to.url)
      ) {
        section = "email-updates";
        detail = "routed";
      }
      verifyingForUpdates = undefined;
    }
    if (
      from &&
      to &&
      isAccountSettingsUrl(from.url) &&
      !isAccountSettingsUrl(to.url) &&
      from.url.pathname === to.url.pathname
    ) {
      if (openedFor === ownerToken) {
        const previousAction = getAccountAction(from.url);
        section =
          returningToUpdates || previousAction === "email-updates"
            ? "email-updates"
            : "account";
        if (
          desktop.current &&
          (returningToUpdates || isAccountListAction(previousAction))
        ) {
          returnAction = previousAction;
          void focusAfterNavigation();
        } else void backToIndex();
        return;
      }
      if (opener?.isConnected) void restoreWorkspaceFocus(opener);
    }
    if (from && to && !isAccountSettingsUrl(to.url)) openedFor = undefined;
    if (!to || !isAccountSettingsUrl(to.url)) return;
    const action = getAccountAction(to.url);
    returnAction =
      from && (!action || action === "email-updates")
        ? getAccountAction(from.url)
        : undefined;
    if (returnAction || action) void focusAfterNavigation();
  });
  async function restoreWorkspaceFocus(target: HTMLElement) {
    await tick();
    workspaceFocusTarget({ opener: target, fallback: "settings" })?.focus({
      preventScroll: true,
    });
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
    if (panel && (accountListPage || section === "email-updates")) {
      scrollBody(panel)?.scrollTo({ top: 0 });
      const verify =
        section === "email-updates" && returnAction === "add-email"
          ? panel.querySelector("a")
          : undefined;
      const button = verify ?? document.getElementById(`${formId}-back`);
      button?.focus({ preventScroll: true });
      return !!button;
    }
    if (panel && isAccountListAction(returnAction)) {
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
      : activeAction && panel?.querySelector<HTMLElement>("input");
    target?.focus({ preventScroll: true });
    return !!target;
  }
  async function backToIndex() {
    detail = undefined;
    await tick();
    document
      .getElementById(`${formId}-${section}`)
      ?.focus({ preventScroll: true });
  }

  async function showSection(id: Section) {
    section = id;
    detail = "local";
    if (!desktop.current) {
      await tick();
      document.getElementById(`${formId}-back`)?.focus();
    }
  }

  function show(trigger: HTMLElement) {
    opener = trigger;
    legalOpener = undefined;
    section = account ? "account" : "language";
    detail = undefined;
    openedFor = ownerToken;
  }
</script>

{@render children(show, (element: HTMLElement) => {
  opener = element;
})}

{#snippet sectionLink(id: Section, label: string)}
  {@const href =
    mobileIndex &&
    !accountLocation &&
    (id === "account" || id === "email-updates")
      ? accountHref?.(id === "account" ? undefined : id)
      : undefined}
  <Button
    variant="unstyled"
    id={`${formId}-${id}`}
    class={desktop.current ? navClass : rowClass}
    aria-current={desktop.current && section === id ? "location" : undefined}
    aria-controls={formId}
    {href}
    onclick={href ? undefined : () => void showSection(id)}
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

{#snippet backButton()}
  <DialogBackButton label={backLabel} id={`${formId}-back`} onclick={back} />
{/snippet}

{#snippet languageControl()}
  <Combobox
    type="single"
    {dir}
    label={m.settings_display_language()}
    placeholder={m.language_search()}
    noResultsLabel={m.language_search_empty()}
    triggerProps={{ "aria-label": m.language_search() }}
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

{#if accountPage === "ai-usage" && account && usageHost()}
  <Dialog
    internal="routed"
    host={usageHost()}
    {dir}
    title={m.settings_ai_usage()}
    closeLabel={m.workspace_dialog_close()}
    open
    rootProps={{
      onOpenChange: (next) => {
        if (!next) oncloseAccountLocation?.();
      },
    }}
  >
    {#key account.userId}<AiUsage {account} />{/key}
  </Dialog>
{:else}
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
    variant={desktop.current && !accountListPage ? "settings" : "auth"}
    title={activeAction
      ? actionTitle
      : desktop.current || mobileIndex
        ? m.app_account_settings()
        : detailTitle}
    backAction={!hasBack
      ? undefined
      : detail !== "local" || activeAction
        ? backButton
        : {
            id: `${formId}-back`,
            label: backLabel,
            dismiss: backToIndex,
            reopen: showSection.bind(undefined, section),
          }}
    description={desktop.current && !activeAction
      ? m.settings_description()
      : undefined}
    closeLabel={m.workspace_dialog_close()}
    contentProps={{
      class:
        !mobileIndex && section === "email-updates"
          ? "max-md:h-(--sheet-limit)"
          : undefined,
      onEscapeKeydown(event: KeyboardEvent) {
        if (!hasBack) return;
        event.preventDefault();
        back();
      },
      onOpenAutoFocus(event: Event) {
        if (section === "legal" && legalOpener) {
          const selected = document.getElementById(`${formId}-${legalOpener}`);
          if (selected) {
            event.preventDefault();
            selected.focus();
          }
        }
        if (accountLocation && focusAccountControl()) event.preventDefault();
      },
      onCloseAutoFocus(event: Event) {
        if (accountAction || !opener?.isConnected) return;
        const target = workspaceFocusTarget({ opener, fallback: "settings" });
        if (target) {
          event.preventDefault();
          target.focus({ preventScroll: true });
        }
      },
    }}
  >
    {#if accountListPage && account}
      <section id={formId} class="grid min-w-0 gap-5">
        {#key account.userId}
          {#if activeAction === "reports"}
            <MyAbuseReports
              userId={account.userId}
              client={account.settingsClient}
            />
          {:else}
            <AccountSessions
              userId={account.userId}
              client={account.settingsClient}
              actions={account.sessionActions}
              {dir}
            />
          {/if}
        {/key}
      </section>
    {:else}
      <div
        class={desktop.current
          ? ["flex min-h-0 gap-6", !activeAction && "h-full"]
          : "min-w-0"}
      >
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
                "email-updates",
                m.settings_email_updates(),
              )}{/if}
            {#if account}{@render sectionLink(
                "ai-usage",
                m.settings_ai_usage(),
              )}{/if}
            <hr class="col-span-full my-2 border-sky-lighter" />
            {@render sectionLink("legal", m.legal_and_privacy())}
            <Button
              variant="unstyled"
              class={desktop.current ? navClass : rowClass}
              href={localizeHref("/activity/nRAynpw")}
              {target}
              {trailingIcon}
              rel="noopener noreferrer"
            >
              {m.settings_product_roadmap()}
            </Button>
            {#if deletion?.kind === "guest"}
              <hr class="col-span-full my-2 border-sky-lighter" />
              {@render sectionLink("delete", m.account_deletion_danger_zone())}
            {/if}
          </nav>
        {/if}
        {#if !mobileIndex && section === "account" && account && accountHref && onbackToAccount}
          <section id={formId} class={panelClass}>
            {#if !activeAction}
              {@render sectionHeading(m.settings_account_details())}
            {/if}
            {#key account.userId}<WorkspaceAccountDetails
                bind:this={detailsPanel}
                {dir}
                {account}
                action={activeAction}
                href={accountHref}
                onback={backToAccount}
              />{/key}
            {#if !activeAction}
              <div class="grid gap-1">
                <Button
                  variant="neutral"
                  size="control"
                  class="
                    min-h-11 w-full font-medium wrap-anywhere whitespace-normal
                  "
                  onclick={() => {
                    account.sessionActions.logout("current");
                  }}
                >
                  <span
                    class="
                      icon-[lucide--log-out] size-4 shrink-0
                      rtl:-scale-x-100
                    "
                    aria-hidden="true"
                  ></span>
                  {m.app_account_logout()}
                </Button>
                {@render dangerZone()}
              </div>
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
        {:else if section === "delete" && deletion?.kind === "guest"}
          <!-- Keep the danger zone mounted so Forward can reopen the deletion review. -->
          <section
            id={formId}
            hidden={mobileIndex}
            class={mobileIndex ? "hidden" : panelClass}
          >
            {@render dangerZone()}
          </section>
        {:else if !mobileIndex && section === "legal"}
          <section id={formId} class={panelClass} aria-label={detailTitle}>
            <div class="flex flex-col gap-1">
              {#each legalLinks as { href, label } (href)}
                <Button
                  id={`${formId}-${href}`}
                  variant="unstyled"
                  {href}
                  {target}
                  rel="noopener noreferrer"
                  class={rowClass}
                  {trailingIcon}
                >
                  {label}
                </Button>
              {/each}
            </div>
          </section>
        {:else if !mobileIndex}
          <section id={formId} class={panelClass}>
            {#if section === "email-updates" && account}
              {@render sectionHeading(m.settings_email_updates())}
              {#key account.userId}
                <EmailSubscriptions
                  client={account.settingsClient}
                  userId={account.userId}
                  target={{ kind: "account" }}
                  verifyHref={accountHref?.("add-email")}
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
{/if}
