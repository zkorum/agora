<script lang="ts">
  import { type Snippet, tick } from "svelte";
  import { SvelteSet } from "svelte/reactivity";

  import * as m from "#lib/paraglide/messages.js";
  import { getLocale, getTextDirection } from "#lib/paraglide/runtime.js";
  import { formatAmount } from "$logic/shared/format-amount.js";
  import type {
    NotificationCategory,
    Notifications,
  } from "$state/agora/notifications.svelte.js";
  import { contentAuthorClock } from "$ui/agora/content-author-clock.js";
  import NotificationEmailWarning from "$ui/agora/notification-email-warning.svelte";
  import NotificationItem from "$ui/agora/notification-item.svelte";
  import Button from "$ui/shared/button.svelte";
  import Skeleton from "$ui/shared/skeleton.svelte";
  import Tabs, { type Tab } from "$ui/shared/tabs.svelte";

  import NotificationExportDialog from "./notification-export-dialog.svelte";
  import {
    notificationSections,
    personalDays,
  } from "./notification-presentation.js";
  import NotificationRow from "./notification-row.svelte";
  import NotificationSearch from "./notification-search.svelte";
  import {
    organizationInvitationHref,
    projectOwnershipOfferHref,
  } from "./organization-links.js";

  let { inbox }: { inbox: Notifications } = $props();
  const instance = $props.id();
  const labels = $derived({
    all: m.notification_all(),
    action: m.notification_action_required(),
    personal: m.notification_personal(),
    projects: m.notification_project_updates(),
  });
  function count(value: number | undefined) {
    if (!value) return undefined;
    return value > 9 ? "9+" : value;
  }
  const tabs = $derived([
    { value: "all", label: labels.all },
    {
      value: "action",
      label: labels.action,
      count: count(inbox.counts?.action),
    },
    {
      value: "personal",
      label: labels.personal,
      count: count(inbox.counts?.personal),
    },
    {
      value: "projects",
      label: labels.projects,
      count: count(inbox.counts?.projects),
    },
  ] satisfies Tab<NotificationCategory>[]);
  let tabsRef = $state<HTMLElement | null>(null);
  const overview = $derived(inbox.category === "all");
  const sections = $derived(notificationSections(inbox));
  const invitations = $derived(
    overview ? inbox.invitations.slice(0, 3) : inbox.invitations,
  );
  const reviews = $derived(
    overview
      ? sections.reviews.slice(0, 3 - invitations.length)
      : sections.reviews,
  );
  const groups = $derived(
    overview ? sections.projects.slice(0, 2) : sections.projects,
  );
  const days = $derived(
    personalDays({
      items: sections.personal,
      now: $contentAuthorClock ?? Date.now(),
    }),
  );
  const email = $derived(
    inbox.category === "personal" &&
      !inbox.filtered &&
      !inbox.scope &&
      inbox.hasEmailWarning,
  );
  const unread = $derived(
    Boolean(
      inbox.counts
        ? inbox.category === "all"
          ? inbox.counts.personal + inbox.counts.projects
          : inbox.category === "action"
            ? 0
            : inbox.counts[inbox.category]
        : inbox.items.some(
            (item) =>
              !item.isRead &&
              !(item.type === "activity_summary" && item.kind === "review"),
          ),
    ),
  );
  const card =
    "min-w-0 overflow-clip rounded-xl border border-sky-lighter bg-sky-white";
  const overviewCollapsed = new SvelteSet<string>();
  const projectsCollapsed = new SvelteSet<string>();
  const collapsed = $derived(overview ? overviewCollapsed : projectsCollapsed);
  const allCollapsed = $derived(
    groups.every((group) => collapsed.has(group.id)),
  );
  function toggleAll() {
    if (allCollapsed) collapsed.clear();
    else for (const group of groups) hideGroup(group.id);
  }
  function hideGroup(id: string) {
    collapsed.add(id);
    if (inbox.expanded.has(id)) inbox.toggleGroup(id);
  }
  async function focusSelectedTab() {
    await tick();
    tabsRef
      ?.querySelector<HTMLElement>('[aria-selected="true"]')
      ?.focus({ preventScroll: true });
    tabsRef?.closest("main")?.scrollTo({ top: 0 });
  }
  const autoPage = $derived(
    inbox.hasMore &&
      !inbox.loadError &&
      !inbox.loadMoreError &&
      !inbox.loadingMore &&
      !inbox.loading,
  );
  const observeRow = $derived(createRowAttachment(inbox));
  function createRowAttachment(owner: Notifications) {
    const rows = new WeakMap<Element, string>();
    let observer: IntersectionObserver | undefined;
    return (slugId: string) => (row: HTMLLIElement) => {
      if (typeof IntersectionObserver !== "function") return;
      observer ??= new IntersectionObserver(
        (entries) => {
          for (const entry of entries) {
            const visibleSlugId = rows.get(entry.target);
            if (visibleSlugId !== undefined)
              owner.setRowVisible({
                slugId: visibleSlugId,
                visible: entry.isIntersecting && entry.intersectionRatio > 0,
              });
          }
        },
        { root: row.closest("main"), threshold: 0.001 },
      );
      rows.set(row, slugId);
      observer.observe(row);
      return () => {
        owner.setRowVisible({ slugId, visible: false });
        rows.delete(row);
        observer?.unobserve(row);
      };
    };
  }

  function observeEnd(load: () => Promise<void>) {
    return (pager: HTMLElement) => {
      if (typeof IntersectionObserver !== "function") return;
      let active = true;
      const observer = new IntersectionObserver(
        (entries) => {
          if (
            !active ||
            pager.contains(document.activeElement) ||
            !entries.some((entry) => entry.isIntersecting)
          )
            return;
          void load();
        },
        { root: pager.closest("main"), rootMargin: "0px 0px 160px 0px" },
      );
      observer.observe(pager);
      return () => {
        active = false;
        observer.disconnect();
      };
    };
  }

  async function toggleGroup({
    id,
    button,
  }: {
    id: string;
    button: HTMLElement;
  }) {
    const collapsing = inbox.expanded.has(id);
    const pane = button.closest("main");
    const heading = button
      .closest("[data-inbox-group]")
      ?.querySelector("h2 button");
    inbox.toggleGroup(id);
    if (!pane || !(heading instanceof HTMLElement)) return;
    await tick();
    if (!heading.isConnected) return;
    if (!collapsing) {
      button
        .closest("[data-inbox-group]")
        ?.querySelectorAll<HTMLElement>("[data-row]")[3]
        ?.focus({ preventScroll: true });
      return;
    }
    const offset =
      heading.getBoundingClientRect().top - pane.getBoundingClientRect().top;
    if (offset < 0) {
      pane.scrollTop += offset;
    }
    heading.focus({ preventScroll: true });
  }

  async function loadManually({
    event,
    projectSlugId,
  }: {
    event: MouseEvent & { currentTarget: HTMLElement };
    projectSlugId?: string;
  }) {
    const button = event.currentTarget;
    const feed = button.closest(
      projectSlugId ? "[data-inbox-group]" : "section",
    );
    const previous = new Set(
      feed?.querySelectorAll("[data-row], [data-group]"),
    );
    if (projectSlugId) await inbox.loadProjectHistory(projectSlugId);
    else await inbox.loadMore();
    await tick();
    const focusStayed = button.isConnected
      ? document.activeElement === button
      : document.activeElement === document.body;
    if (!feed?.isConnected || !focusStayed || event.detail !== 0) return;
    Array.from(feed.querySelectorAll<HTMLElement>("[data-row], [data-group]"))
      .find((row) => !previous.has(row))
      ?.focus();
  }
</script>

{#snippet problem(
  id: string,
  message: string,
  loading: boolean,
  retry: (event: MouseEvent & { currentTarget: HTMLElement }) => Promise<void>,
)}
  <div
    class="
      flex flex-wrap items-center justify-between gap-2 rounded-lg border
      border-sky-lighter bg-sky-white px-4 py-2
    "
  >
    <p {id} role="alert" class="text-sm text-ink-dark">{message}</p>
    <Button
      variant="neutral"
      size="control"
      {loading}
      onclick={retry}
      aria-describedby={id}>{m.auth_retry()}</Button
    >
  </div>
{/snippet}

{#snippet heading(category: Exclude<NotificationCategory, "all">)}
  {#if overview}
    <div class="flex items-center justify-between gap-2">
      <h2 class="font-semibold text-ink-dark">{labels[category]}</h2>
      {#if inbox.moreCategories.includes(category)}
        <Button
          variant="ghost"
          size="control"
          class="whitespace-normal"
          onclick={() => {
            inbox.setCategory(category);
            void focusSelectedTab();
          }}
        >
          {m.notification_see_all()}<span class="sr-only"
            >{labels[category]}</span
          >
          <span
            class="
              icon-[lucide--arrow-right] size-4 shrink-0
              rtl:rotate-180
            "
            aria-hidden="true"
          ></span>
        </Button>
      {/if}
    </div>
  {/if}
{/snippet}

{#snippet flat(items: Notifications["items"], showProject: boolean)}
  <ol class={[card, "divide-y divide-sky-lighter"]}>
    {#each items as item (item.slugId)}
      <NotificationRow {inbox} {item} {observeRow} {showProject} />
    {/each}
  </ol>
{/snippet}

{#snippet actions()}
  <ol class={[card, "divide-y divide-sky-lighter"]}>
    {#each invitations as invitation (`${invitation.kind}:${invitation.invitationSlugId}`)}
      {@const membership = invitation.kind === "membership"}
      {@const title = membership
        ? m.notification_join({ organization: invitation.title })
        : m.notification_co_own({ project: invitation.title })}
      <li>
        <Button
          variant="unstyled"
          data-row={invitation.invitationSlugId}
          href={membership
            ? organizationInvitationHref(invitation.invitationSlugId)
            : projectOwnershipOfferHref(invitation.invitationSlugId)}
          class="
            flex w-full items-center gap-3 p-4 text-start text-ink-dark
            hover:bg-sky-lightest
            focus-visible:outline-2 focus-visible:-outline-offset-2
            focus-visible:outline-primary-base
          "
        >
          <span
            class="
              grid size-9 shrink-0 place-items-center rounded-xl
              bg-primary-lightest text-primary-base
            "
          >
            <span
              class={[
                "size-5",
                membership
                  ? "icon-[lucide--user-plus]"
                  : "icon-[lucide--handshake]",
              ]}
              aria-hidden="true"
            ></span>
          </span>
          <span class="grid min-w-0 flex-1 gap-1">
            <span class="truncate text-sm font-semibold" {title}>{title}</span>
            <span class="flex min-w-0 gap-1 text-xs text-ink-light">
              {#if invitation.subtitle}<bdi
                  class="truncate"
                  title={invitation.subtitle}>{invitation.subtitle}</bdi
                > ·
              {/if}
              <time class="shrink-0" datetime={invitation.expiresAt}
                >{m.org_invitation_expires()}: {new Date(
                  invitation.expiresAt,
                ).toLocaleDateString(getLocale())}</time
              >
            </span>
          </span>
          <span
            class="
              icon-[lucide--chevron-right] size-4 shrink-0 text-ink-light
              rtl:rotate-180
            "
            aria-hidden="true"
          ></span>
        </Button>
      </li>
    {/each}
    {#each reviews as group (group.id)}
      {@const first = group.items[0]}
      {#if group.items.length === 1}
        <NotificationRow {inbox} item={first} {observeRow} showProject />
      {:else}
        {@const key = `review:${group.id}`}
        {@const expanded = inbox.expanded.has(key)}
        <li tabindex="-1" data-row={key}>
          <NotificationItem
            leading="clipboard-list"
            pending
            unread={false}
            title={m.notification_pending({
              count: group.items.reduce((sum, item) => sum + item.count, 0),
            })}
            projectTitle={inbox.scope ? undefined : group.title}
            conversation={{
              title: m.project_workspace_activity_count({
                count: formatAmount(group.items.length),
              }),
            }}
            createdAt={first.createdAt}
            disclosure={{
              expanded,
              toggle: () => {
                inbox.toggleGroup(key);
              },
            }}
          />
          {#if expanded}
            <ol
              class="
                ms-4 divide-y divide-sky-lighter border-s border-t
                border-sky-lighter
              "
            >
              {#each group.items as item (item.slugId)}
                <NotificationRow {inbox} {item} {observeRow} />
              {/each}
            </ol>
          {/if}
        </li>
      {/if}
    {/each}
  </ol>
{/snippet}

{#snippet projectCards()}
  {#each groups as group (group.id)}
    {@const expanded = inbox.expanded.has(group.id)}
    {@const hidden = collapsed.has(group.id)}
    {@const preview = inbox.projectPreviews.get(group.id)}
    {@const history = inbox.projectHistory.get(group.id)}
    {@const cursor = history ? history.nextCursor : preview?.nextCursor}
    {@const total =
      preview?.unreadCount ?? group.items.filter((item) => !item.isRead).length}
    <div data-inbox-group class={card}>
      <h2>
        <Button
          variant="unstyled"
          data-group={group.id}
          aria-expanded={!hidden}
          class="
            flex min-h-12 w-full cursor-pointer items-center gap-2 px-3 py-2
            text-start text-sm font-semibold text-ink-dark
            hover:bg-sky-lightest
            focus-visible:outline-2 focus-visible:-outline-offset-2
            focus-visible:outline-primary-base
          "
          onclick={() => {
            if (!collapsed.delete(group.id)) hideGroup(group.id);
          }}
        >
          <span
            class="icon-[lucide--folder] size-5 shrink-0 text-ink-light"
            aria-hidden="true"
          ></span>
          <bdi class="min-w-0 flex-1 truncate" title={group.title}
            >{group.title}</bdi
          >
          {#if total}<span class="text-xs font-normal text-ink-light"
              >{formatAmount(total)} {m.notification_unread()}</span
            >{/if}
          <span
            class={[
              "icon-[lucide--chevron-down] size-4 shrink-0 text-ink-light",
              !hidden && "rotate-180",
            ]}
            aria-hidden="true"
          ></span>
        </Button>
      </h2>
      {#if !hidden}
        <ol class="divide-y divide-sky-lighter border-t border-sky-lighter">
          {#each expanded ? group.items : group.items.slice(0, 3) as item (item.slugId)}
            <NotificationRow {inbox} {item} {observeRow} />
          {/each}
        </ol>
        {#if expanded && cursor}
          {@const load = () => inbox.loadProjectHistory(group.id)}
          {#if history?.error}
            {@render problem(
              `${instance}-project-${group.id}`,
              m.notification_more_error(),
              history.loading,
              (event) => loadManually({ event, projectSlugId: group.id }),
            )}
          {:else if history?.loading}
            <p role="status" class="p-2 text-center text-sm text-ink-light"
              >{m.notification_loading()}</p
            >
          {:else if !inbox.loading && !inbox.loadError}
            <div class="h-px" {@attach observeEnd(load)}></div>
          {/if}
        {/if}
        {#if group.items.length > 3}
          <div
            class={[
              "border-t border-sky-lighter bg-sky-white p-1",
              expanded && "sticky bottom-0 z-10",
            ]}
          >
            <Button
              variant="ghost"
              size="control"
              class="w-full whitespace-normal"
              aria-expanded={expanded}
              onclick={(event: MouseEvent & { currentTarget: HTMLElement }) =>
                toggleGroup({ id: group.id, button: event.currentTarget })}
            >
              {expanded ? m.notification_less() : m.notification_more()}
              <span
                class={[
                  "icon-[lucide--chevron-down] size-4 shrink-0",
                  expanded && "rotate-180",
                ]}
                aria-hidden="true"
              ></span>
            </Button>
          </div>
        {/if}
      {/if}
    </div>
  {/each}
{/snippet}

<section class="min-w-0" aria-label={m.app_nav_notifications()}>
  <Tabs
    bind:tabsRef
    value={inbox.category}
    onValueChange={(value: NotificationCategory) => {
      inbox.setCategory(value);
    }}
    {tabs}
    label={m.app_nav_notifications()}
    rootProps={{ dir: getTextDirection() }}
  >
    {#snippet layout(list: Snippet, panels: Snippet)}
      <div
        class="
          **:[[role=tab]]:min-w-0 **:[[role=tab]]:gap-1 **:[[role=tab]]:px-1
          **:[[role=tab]]:wrap-anywhere
          sm:**:[[role=tab]]:px-2.5
          **:[[role=tablist]]:px-0
        "
      >
        {@render list()}
      </div>
      <div class="my-3 flex min-w-0 flex-wrap items-center gap-2">
        <NotificationSearch {inbox} />
        {#if inbox.category === "projects" && !inbox.scope && groups.length}
          <Button
            variant="quiet"
            size="control"
            class="whitespace-normal"
            onclick={toggleAll}
          >
            <span
              class={[
                "size-4 shrink-0",
                allCollapsed
                  ? "icon-[lucide--chevrons-up-down]"
                  : "icon-[lucide--chevrons-down-up]",
              ]}
              aria-hidden="true"
            ></span>
            {allCollapsed
              ? m.notification_expand_all()
              : m.notification_collapse_all()}
          </Button>
        {/if}
        {#if inbox.filtered}
          <Button
            variant="ghost"
            size="control"
            class="ms-auto whitespace-normal"
            onclick={(event: MouseEvent & { currentTarget: HTMLElement }) => {
              inbox.clearFilters();
              event.currentTarget
                .closest("section")
                ?.querySelector("input")
                ?.focus();
            }}>{m.history_clear()}</Button
          >
        {:else if unread || inbox.markingAll}
          <Button
            variant="ghost"
            size="control"
            class="ms-auto whitespace-normal"
            loading={inbox.markingAll}
            onclick={() => inbox.markAllRead()}
          >
            <span
              class="icon-[lucide--check-check] size-4 shrink-0"
              aria-hidden="true"
            ></span>
            {m.notification_mark_all()}
          </Button>
        {/if}
      </div>
      {@render panels()}
    {/snippet}
    {#snippet panel()}
      <div class="grid min-w-0 grid-cols-1 content-start gap-5">
        {#if inbox.markReadError || inbox.retryingMarkRead}{@render problem(
            `${instance}-mark`,
            m.notification_mark_read_error(),
            inbox.retryingMarkRead,
            () => inbox.retryMarkRead(),
          )}{/if}
        {#if inbox.loadError || inbox.retrying}{@render problem(
            `${instance}-head`,
            m.notification_load_error(),
            inbox.retrying,
            () => inbox.retry(),
          )}{/if}
        {#if email}
          <div data-inbox-warning class="sticky top-0 z-10 bg-sky-off-white">
            <NotificationEmailWarning />
          </div>
        {/if}
        {#if inbox.items.length || invitations.length}
          {#if reviews.length || invitations.length}
            <div class="grid min-w-0 grid-cols-1 gap-3">
              {@render heading("action")}
              {@render actions()}
            </div>
          {/if}
          {#if sections.personal.length}
            {#if overview}
              <div class="grid min-w-0 grid-cols-1 gap-3">
                {@render heading("personal")}
                {@render flat(sections.personal.slice(0, 3), true)}
              </div>
            {:else}
              {#each days as day (day.id)}
                <div class="grid min-w-0 grid-cols-1 gap-2">
                  <h2 class="text-sm font-semibold text-ink-light"
                    >{day.title}</h2
                  >
                  {@render flat(day.items, true)}
                </div>
              {/each}
            {/if}
          {/if}
          {#if sections.updates.length}
            <div class="grid min-w-0 grid-cols-1 gap-3">
              {@render heading("projects")}
              {#if inbox.scope}
                {@render flat(
                  overview ? sections.updates.slice(0, 3) : sections.updates,
                  false,
                )}
              {:else}
                {@render projectCards()}
              {/if}
            </div>
          {/if}
        {:else if inbox.loading}
          <div
            role="status"
            class="
              grid gap-3 rounded-xl border border-sky-lighter bg-sky-white p-4
            "
          >
            <span class="sr-only">{m.notification_loading()}</span>
            {#each [1, 2, 3] as placeholder (placeholder)}
              <div class="flex items-start gap-3 py-2">
                <Skeleton class="size-9" />
                <div class="grid flex-1 gap-2"
                  ><Skeleton class="w-2/3" /><Skeleton class="w-4/5" /></div
                >
              </div>
            {/each}
          </div>
        {:else if !inbox.loadError && !email && !inbox.hasMore}
          <p
            role="status"
            class="
              rounded-xl border border-dashed border-sky-lighter py-12
              text-center text-sm text-ink-light
            "
          >
            {inbox.filtered || inbox.scope
              ? m.history_no_matches()
              : m.notification_empty()}
          </p>
        {/if}
        {#if inbox.hasMore}
          <div
            class="
              flex min-h-px flex-wrap items-center justify-center gap-2 px-4
              py-2
            "
            {@attach autoPage ? observeEnd(() => inbox.loadMore()) : undefined}
          >
            {#if inbox.loadMoreError}
              <p
                id={`${instance}-older`}
                role="alert"
                class="text-sm text-ink-dark">{m.notification_more_error()}</p
              >
            {/if}
            <Button
              size="control"
              variant="neutral"
              loading={inbox.loadingMore}
              aria-live="polite"
              aria-describedby={inbox.loadMoreError
                ? `${instance}-older`
                : undefined}
              onclick={(event: MouseEvent & { currentTarget: HTMLElement }) =>
                loadManually({ event })}
            >
              {inbox.loadingMore
                ? m.notification_loading()
                : inbox.loadMoreError
                  ? m.auth_retry()
                  : m.explore_load_more()}
            </Button>
          </div>
        {/if}
      </div>
    {/snippet}
  </Tabs>
</section>
<NotificationExportDialog />
