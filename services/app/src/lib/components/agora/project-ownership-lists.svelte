<script lang="ts">
  import { useQueryClient } from "@tanstack/svelte-query";
  import { type Snippet, tick } from "svelte";

  import {
    ownershipOrganizationLabel,
    type ProjectOwnershipState,
  } from "#lib/api/project-ownership.js";
  import * as m from "#lib/paraglide/messages.js";
  import { getLocale, getTextDirection } from "#lib/paraglide/runtime.js";
  import { snapshot } from "$app/navigation";
  import { navigating } from "$app/state";
  import { formatExactAmount } from "$logic/shared/format-amount.js";
  import Button from "$ui/shared/button.svelte";
  import Icon from "$ui/shared/icon.svelte";
  import SearchField from "$ui/shared/search-field.svelte";
  import Tabs from "$ui/shared/tabs.svelte";

  import EditorDialog from "./editor-dialog.svelte";
  import OrganizationIdentity from "./organization-identity.svelte";
  import OrganizationInvitationDates from "./organization-invitation-dates.svelte";
  import { getProjectManagementSession } from "./project-management-session.js";
  import ProjectOwnerRow from "./project-owner-row.svelte";

  type List = "owners" | "invitations";
  type Owners = ProjectOwnershipState["owners"];
  type Invitations = ProjectOwnershipState["invitations"];
  let {
    projectSlugId,
    saved,
    disabled,
    onrequest,
    children,
  }: {
    projectSlugId: string;
    saved: ProjectOwnershipState;
    disabled: boolean;
    onrequest: (input: {
      next:
        | { action: "remove"; targetSlugId: string }
        | { action: "cancel"; invitationSlugId: string };
      opener: HTMLElement | null;
    }) => void;
    children: Snippet;
  } = $props();
  const id = $props.id();
  const previewSize = 3;
  const batchSize = 12;
  const adminIds = $derived(new Set(saved.senderSlugIds));
  const owners = $derived(
    [...saved.owners].sort(
      (a, b) =>
        Number(adminIds.has(b.organizationSlugId)) -
        Number(adminIds.has(a.organizationSlugId)),
    ),
  );
  const invitations = $derived(
    adminIds.size
      ? [...saved.invitations].sort(
          (a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt),
        )
      : [],
  );
  const tabs = $derived.by(() => {
    const items: { value: List; label: string; count: string }[] = [
      {
        value: "owners",
        label: m.project_ownership_active(),
        count: formatExactAmount(owners.length),
      },
    ];
    if (invitations.length)
      items.push({
        value: "invitations",
        label: m.org_pending(),
        count: formatExactAmount(invitations.length),
      });
    return items;
  });

  let view = $state<List>();
  let opener: HTMLElement | undefined;
  let search = $state("");
  let searchInput = $state.raw<HTMLInputElement | null>(null);
  let limit = $state(batchSize);
  const active = $derived(
    view === "invitations" && invitations.length ? "invitations" : "owners",
  );
  const needle = $derived(
    search.trim().normalize().toLocaleLowerCase(getLocale()),
  );
  const matches = (text: string) =>
    text.normalize().toLocaleLowerCase(getLocale()).includes(needle);
  const matchingOwners = $derived(
    needle
      ? owners.filter((org) => matches(ownershipOrganizationLabel(org)))
      : owners,
  );
  const matchingInvitations = $derived(
    needle
      ? invitations.filter(
          (item) =>
            matches(ownershipOrganizationLabel(item.sender)) ||
            matches(
              item.recipientKind === "organization"
                ? ownershipOrganizationLabel(item.recipient)
                : item.recipientEmail,
            ),
        )
      : invitations,
  );
  const count = $derived(
    active === "owners" ? matchingOwners.length : matchingInvitations.length,
  );

  interface OwnerReturn {
    organizationSlugId: string;
    members: boolean;
    search: string | undefined;
    limit: number;
  }
  const cache = useQueryClient();
  const session = getProjectManagementSession();
  const returnKey = (token: string) => [
    "project-owner-return",
    session.userId,
    projectSlugId,
    token,
  ];
  let following: { href: string; organizationSlugId: string } | undefined;
  // Kit persists snapshots. Keep the owner and any search text in the
  // account's in-memory cache, and only capture a link that actually navigated.
  snapshot({
    id: "project-owner-return",
    capture() {
      const userId = session.userId;
      const to = navigating.to;
      if (!userId || !following || to?.url.href !== following.href) return;
      const token = crypto.randomUUID();
      cache.getQueryCache().build<OwnerReturn>(cache, {
        queryKey: returnKey(token),
        meta: { privateResultsUserId: userId },
        initialData: {
          organizationSlugId: following.organizationSlugId,
          members:
            to.route.id === "/(agora)/organizations/[organizationSlug]/members",
          search: view && active === "owners" ? search : undefined,
          limit,
        },
      });
      return token;
    },
    restore(token: string | undefined) {
      const previous =
        token && cache.getQueryData<OwnerReturn>(returnKey(token));
      if (previous) void restoreOwner(previous);
    },
  });

  async function restoreOwner(previous: OwnerReturn) {
    const isOwner = (org: Owners[number]) =>
      org.organizationSlugId === previous.organizationSlugId;
    const index = owners.findIndex(isOwner);
    if (index < 0) return;
    const expanded =
      owners.length > previewSize &&
      (previous.search !== undefined || index >= previewSize);
    if (expanded) {
      view = "owners";
      search = previous.search ?? "";
      if (!matchingOwners.some(isOwner)) search = "";
      limit = Math.max(previous.limit, index + 1);
      opener = document.getElementById(`${id}-owners-more`) ?? undefined;
    }
    // Allow the settings dialog and optional View all portal to mount and
    // run their initial focus before revealing the returning row.
    await tick();
    requestAnimationFrame(() => {
      const row = document.getElementById(
        `${id}-${expanded ? "all" : "preview"}-${previous.organizationSlugId}`,
      );
      if (!row) return;
      // Align the settings section first so the scroller selects Organizations,
      // even when the first owner would fit with Details still on screen.
      const origin = expanded ? opener : row;
      origin?.closest("section")?.scrollIntoView({ block: "start" });
      origin?.scrollIntoView({ block: "nearest" });
      if (expanded) row.scrollIntoView({ block: "center" });
      (
        row.querySelector<HTMLElement>(previous.members ? "button" : "a") ?? row
      ).focus({ preventScroll: true });
    });
  }

  function filter(value: string) {
    search = value;
    limit = batchSize;
  }

  function select(next: List) {
    filter("");
    view = next;
  }

  async function loadMore() {
    const firstNew = limit;
    limit += batchSize;
    await tick();
    const row = searchInput
      ?.closest('[role="tabpanel"]')
      ?.querySelectorAll("li")[firstNew];
    (row?.querySelector<HTMLElement>("a, button:enabled") ?? row)?.focus();
  }

  function restoreFocus(event: Event) {
    event.preventDefault();
    if (opener?.isConnected) opener.focus({ preventScroll: true });
    else document.getElementById(id)?.focus();
    opener = undefined;
  }
</script>

{#snippet ownerList(rows: Owners, scope: "preview" | "all")}
  <ul
    class="
      min-w-0 divide-y divide-sky-lighter rounded-xl border border-sky-lighter
      bg-sky-white
    "
    aria-label={m.project_ownership_active()}
  >
    {#each rows as owner (owner.organizationSlugId)}
      <ProjectOwnerRow
        id={`${id}-${scope}-${owner.organizationSlugId}`}
        {owner}
        onfollow={(href: string) => {
          following = { href, organizationSlugId: owner.organizationSlugId };
        }}
        admin={adminIds.has(owner.organizationSlugId)}
        removable={adminIds.size > 0 && owners.length > 1}
        {disabled}
        onremove={(opener: HTMLButtonElement | null) => {
          onrequest({
            next: { action: "remove", targetSlugId: owner.organizationSlugId },
            opener,
          });
        }}
      />
    {/each}
  </ul>
{/snippet}

{#snippet invitationList(rows: Invitations)}
  <ul
    class="
      min-w-0 divide-y divide-sky-lighter rounded-xl border border-sky-lighter
      bg-sky-white
    "
    aria-label={m.project_ownership_pending()}
  >
    {#each rows as item (item.invitationSlugId)}
      <li
        tabindex="-1"
        class="flex min-w-0 flex-wrap items-center justify-between gap-2 p-3"
      >
        <div class="grid min-w-0 flex-1 basis-60 gap-1 wrap-anywhere">
          {#if item.recipientKind === "organization"}
            <OrganizationIdentity organization={item.recipient} />
          {:else}
            <span class="flex min-w-0 items-center gap-2 font-medium">
              <Icon name="mail" size={18} />
              <bdi dir="ltr">{item.recipientEmail}</bdi>
            </span>
          {/if}
          <p class="text-sm text-ink-light">
            {m.project_ownership_sending_organization()}:
            <bdi>{ownershipOrganizationLabel(item.sender)}</bdi>
          </p>
          <OrganizationInvitationDates
            createdAt={Date.parse(item.createdAt)}
            expiresAt={Date.parse(item.expiresAt)}
          />
        </div>
        <Button
          variant="neutral"
          size="control"
          class="max-w-full wrap-anywhere whitespace-normal"
          aria-haspopup="dialog"
          {disabled}
          onclick={(
            event: MouseEvent & { currentTarget: HTMLButtonElement },
          ) => {
            onrequest({
              next: {
                action: "cancel",
                invitationSlugId: item.invitationSlugId,
              },
              opener: event.currentTarget,
            });
          }}>{m.project_ownership_cancel()}</Button
        >
      </li>
    {/each}
  </ul>
{/snippet}

{#snippet heading(list: List, label: string, total: number)}
  <div class="flex flex-wrap items-center justify-between gap-x-2">
    <h3
      class="flex items-center gap-2 font-semibold"
      id={list === "owners" ? id : undefined}
      tabindex="-1"
    >
      {label}
      <span class="rounded-md bg-sky-lighter px-2 py-0.5 text-sm tabular-nums"
        >{formatExactAmount(total)}</span
      >
    </h3>
    {#if total > previewSize}
      <Button
        id={`${id}-${list}-more`}
        variant="ghost"
        size="control"
        aria-haspopup="dialog"
        aria-label={`${m.explore_view_all()}: ${label}`}
        onclick={(event: MouseEvent & { currentTarget: HTMLButtonElement }) => {
          opener = event.currentTarget;
          select(list);
        }}>{m.explore_view_all()}</Button
      >
    {/if}
  </div>
{/snippet}

{@render heading("owners", m.project_ownership_active(), owners.length)}
{@render ownerList(owners.slice(0, previewSize), "preview")}
{#if adminIds.size && owners.length === 1}
  <p class="text-sm text-ink-light">{m.project_ownership_last_owner()}</p>
{/if}
{#if invitations.length}
  {@render heading(
    "invitations",
    m.project_ownership_pending(),
    invitations.length,
  )}
  {@render invitationList(invitations.slice(0, previewSize))}
{/if}

{#if view}
  <EditorDialog
    internal
    bind:open={
      () => view !== undefined,
      (open) => {
        if (!open) view = undefined;
      }
    }
    dirty={false}
    title={m.project_create_owner_heading()}
    closeLabel={m.workspace_dialog_close()}
    dir={getTextDirection()}
    contentProps={{ onCloseAutoFocus: restoreFocus }}
  >
    <div class="grid min-w-0 gap-3 px-1 pt-4 pb-1 [--search-field-width:100%]">
      <Tabs
        {tabs}
        value={active}
        label={m.project_create_owner_heading()}
        appearance="pills"
        rootProps={{ dir: getTextDirection() }}
        onValueChange={select}
      >
        {#snippet panel(list)}
          <div class="grid min-w-0 gap-3 py-3">
            <SearchField
              label={list === "owners"
                ? m.project_ownership_search()
                : m.project_ownership_search_invitations()}
              bind:value={() => search, filter}
              bind:ref={searchInput}
            />
            {#if !count}
              <p role="status">{m.history_no_matches()}</p>
            {:else}
              <p class="sr-only" role="status">
                {m.explore_results_shown({
                  shown: formatExactAmount(Math.min(limit, count)),
                  total: formatExactAmount(count),
                })}
              </p>
              {#if list === "owners"}
                {@render ownerList(matchingOwners.slice(0, limit), "all")}
              {:else}
                {@render invitationList(matchingInvitations.slice(0, limit))}
              {/if}
              {#if count > limit}
                <Button
                  variant="neutral"
                  size="control"
                  class="justify-self-center"
                  onclick={loadMore}
                >
                  {m.explore_load_more()}
                </Button>
              {/if}
            {/if}
          </div>
        {/snippet}
      </Tabs>
      {@render children()}
    </div>
  </EditorDialog>
{:else}
  {@render children()}
{/if}
