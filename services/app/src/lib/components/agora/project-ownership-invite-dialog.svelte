<script lang="ts">
  import { createQuery } from "@tanstack/svelte-query";

  import {
    type ProjectOwnershipState,
    searchProjectOwnershipOptions,
    visibleOwnershipData,
  } from "#lib/api/project-ownership.js";
  import { showReadRetry } from "#lib/api/safe-read-retry.js";
  import * as m from "#lib/paraglide/messages.js";
  import { getTextDirection } from "#lib/paraglide/runtime.js";
  import { getDisplayLocale } from "$components/shared/display-language-navigation.js";
  import { exploreOrganizationHref } from "$logic/agora/participant-paths.js";
  import Button from "$ui/shared/button.svelte";
  import Field from "$ui/shared/field.svelte";
  import Icon from "$ui/shared/icon.svelte";
  import ReadRetry from "$ui/shared/read-retry.svelte";
  import SearchField from "$ui/shared/search-field.svelte";
  import SelectionCard from "$ui/shared/selection-card.svelte";
  import Skeleton from "$ui/shared/skeleton.svelte";
  import Tabs from "$ui/shared/tabs.svelte";

  import {
    normalizeEmail,
    zodEmail,
  } from "../../../../../shared/src/types/zod-email.js";
  import EditorDialog from "./editor-dialog.svelte";
  import OrganizationIdentity from "./organization-identity.svelte";
  import { profileHref } from "./organization-links.js";
  import OrganizationPicker from "./organization-picker.svelte";
  import { getProjectManagementSession } from "./project-management-session.js";

  type OwnershipOffer = { senderSlugId: string } & (
    | { action: "email"; email: string }
    | { action: "add" | "invite"; targetSlugId: string }
  );
  type Method = "email" | "organization";
  let {
    open,
    projectSlugId,
    saved,
    senders,
    senderSlugId = $bindable(),
    working,
    uncertain,
    error,
    onedit,
    onsend,
    oncheck,
    onclose,
    restoreFocus,
  }: {
    open: boolean;
    projectSlugId: string;
    saved: ProjectOwnershipState;
    senders: ProjectOwnershipState["owners"];
    senderSlugId: string | undefined;
    working: boolean;
    uncertain: boolean;
    error: string;
    onedit: () => void;
    onsend: (offer: OwnershipOffer) => void;
    oncheck: () => void;
    onclose: () => void;
    restoreFocus: (event: Event) => void;
  } = $props();
  const session = getProjectManagementSession();
  const id = $props.id();
  const tabs = $derived([
    { value: "email", label: m.email_label(), icon: "mail" },
    {
      value: "organization",
      label: m.project_ownership_organization_search(),
      icon: "building",
    },
  ] as const);
  let tab = $state<Method>("email");
  const locked = $derived(working || uncertain);
  // Never silently switch the sending organization on an access refresh.
  const sender = $derived(
    senders.find((org) => org.organizationSlugId === senderSlugId),
  );
  let email = $state("");
  const parsed = $derived(zodEmail.safeParse(normalizeEmail(email)));
  const emailError = $derived(
    !parsed.success
      ? email && m.org_invite_email_invalid()
      : saved.invitations.some(
            (item) =>
              item.recipientKind === "email" &&
              normalizeEmail(item.recipientEmail) === parsed.data,
          )
        ? m.project_ownership_duplicate()
        : undefined,
  );
  let search = $state("");
  let selected = $state.raw<{
    action: "add" | "invite";
    targetSlugId: string;
  }>();
  const query = $derived(open && tab === "organization" ? search.trim() : "");
  const results = createQuery(() =>
    searchProjectOwnershipOptions({
      session,
      locale: getDisplayLocale(),
      projectSlugId,
      senderSlugId:
        sender?.organizationSlugId ?? senders.at(0)?.organizationSlugId,
      query,
    }),
  );
  const matches = $derived(
    visibleOwnershipData({ query: results, userId: session.userId })?.map(
      (match) => {
        const slug = match.organizationSlugId;
        if (saved.owners.some((org) => org.organizationSlugId === slug))
          return { ...match, action: "owner" as const };
        if (
          saved.invitations.some(
            (item) =>
              item.recipientKind === "organization" &&
              item.recipient.organizationSlugId === slug,
          )
        )
          return { ...match, action: "pending" as const };
        return match;
      },
    ),
  );
  const offer = $derived.by((): OwnershipOffer | undefined => {
    if (!sender) return;
    if (tab === "email") {
      if (parsed.success && !emailError)
        return {
          action: "email",
          senderSlugId: sender.organizationSlugId,
          email: parsed.data,
        };
    } else if (
      selected &&
      matches?.some(
        (org) =>
          org.organizationSlugId === selected?.targetSlugId &&
          org.action === selected.action,
      )
    ) {
      return { ...selected, senderSlugId: sender.organizationSlugId };
    }
  });

  function submit() {
    if (working) return;
    if (uncertain) oncheck();
    else if (offer) onsend(offer);
  }

  function afterClose(event: Event) {
    if (open) return;
    tab = "email";
    email = "";
    search = "";
    selected = undefined;
    restoreFocus(event);
  }
</script>

<EditorDialog
  internal
  narrowView
  bind:open={
    () => open,
    (open) => {
      if (!open) onclose();
    }
  }
  dirty={false}
  busy={working}
  title={m.project_ownership_invite_organization()}
  description={m.project_ownership_equal_rights()}
  closeLabel={m.workspace_dialog_close()}
  dir={getTextDirection()}
  contentProps={{ onCloseAutoFocus: afterClose }}
>
  <div class="grid grid-cols-1 gap-5">
    {#if senders.length > 1 || !sender}
      <OrganizationPicker
        organizations={senders}
        label={m.project_ownership_send_as()}
        placeholder={m.project_create_choose_organization()}
        required
        disabled={locked}
        bind:value={
          () => senderSlugId ?? "",
          (value: string) => {
            onedit();
            senderSlugId = value || undefined;
          }
        }
      />
    {:else}
      <div class="flex flex-wrap items-center gap-x-3 gap-y-1">
        <span class="text-sm font-medium text-ink-light"
          >{m.project_ownership_send_as()}</span
        >
        <OrganizationIdentity organization={sender} />
      </div>
    {/if}
    <Tabs
      {tabs}
      label={m.project_ownership_invite_organization()}
      value={tab}
      appearance="adaptive-pills"
      rootProps={{
        dir: getTextDirection(),
        class: "[&>[role=tablist]]:w-fit",
      }}
      onValueChange={(next: Method) => {
        if (locked) return;
        onedit();
        tab = next;
      }}
    >
      {#snippet panel(method)}
        <div class="grid grid-cols-1 gap-3 pt-4 [--search-field-width:100%]">
          {#if method === "email"}
            <Field
              label={m.org_email()}
              hint={m.project_ownership_email_hint()}
              error={uncertain ? undefined : emailError}
              bind:value={email}
              inputProps={{
                type: "email",
                dir: "ltr",
                required: true,
                maxlength: 254,
                autocomplete: "off",
                disabled: locked,
                oninput: onedit,
                onkeydown: (event: KeyboardEvent) => {
                  if (event.key === "Enter" && !event.isComposing) {
                    event.preventDefault();
                    submit();
                  }
                },
              }}
            />
          {:else}
            <SearchField
              label={m.project_ownership_search()}
              disabled={locked}
              maxlength={200}
              bind:value={
                () => search,
                (value: string) => {
                  onedit();
                  selected = undefined;
                  search = value;
                }
              }
            />
            {#if query}
              {#if showReadRetry(results)}
                <ReadRetry
                  message={m.project_create_options_error()}
                  loading={results.isFetching}
                  retry={() => void results.refetch()}
                />
              {:else if !matches}
                <p class="sr-only" role="status"
                  >{m.project_create_options_loading()}</p
                >
                <Skeleton class="h-16 w-full rounded-xl" />
              {:else if !matches.length}
                <p role="status">{m.project_ownership_no_matches()}</p>
              {/if}
              {#if matches?.length}
                <fieldset class="grid min-w-0 gap-2">
                  <legend class="sr-only"
                    >{m.project_ownership_results()}</legend
                  >
                  {#each matches as match (match.organizationSlugId)}
                    {@const action = match.action}
                    {@const profile =
                      action === "add" ||
                      saved.senderSlugIds.includes(match.organizationSlugId)
                        ? profileHref(match.organizationSlugId)
                        : match.organizationHandle &&
                          exploreOrganizationHref(match.organizationHandle)}
                    <div
                      class="
                        grid min-w-0 grid-cols-[minmax(0,1fr)_auto] items-center
                        gap-1
                      "
                    >
                      <SelectionCard
                        mode="radio"
                        compact
                        name={id}
                        value={match.organizationSlugId}
                        checked={selected?.targetSlugId ===
                          match.organizationSlugId &&
                          selected.action === action}
                        disabled={locked ||
                          action === "owner" ||
                          action === "pending"}
                        onselect={(targetSlugId: string) => {
                          if (action === "invite" || action === "add") {
                            onedit();
                            selected = { action, targetSlugId };
                          }
                        }}
                      >
                        {#snippet heading()}
                          <OrganizationIdentity organization={match} />
                        {/snippet}
                        {#if action === "owner"}{m.project_ownership_already_owner()}
                        {:else if action === "pending"}{m.project_ownership_duplicate()}
                        {:else if action === "add"}{m.project_ownership_direct_add()}{/if}
                      </SelectionCard>
                      {#if profile}
                        <Button
                          variant="quiet"
                          size="icon"
                          disabled={locked}
                          href={profile}
                          aria-label={`${m.project_ownership_profile()}: ${match.name}`}
                        >
                          <Icon name="eye" size={18} />
                        </Button>
                      {/if}
                    </div>
                  {/each}
                </fieldset>
              {/if}
            {/if}
          {/if}
        </div>
      {/snippet}
    </Tabs>
  </div>
  {#snippet footer()}
    {#if error}<p role="alert" class="w-full text-red-darkest">{error}</p>{/if}
    <Button
      variant="neutral"
      size="control"
      disabled={working}
      onclick={onclose}
    >
      {m.project_create_cancel()}
    </Button>
    <Button
      variant="solid"
      size="control"
      loading={working}
      disabled={!working && !uncertain && !offer}
      onclick={submit}
    >
      {uncertain
        ? m.org_check_again()
        : tab === "organization" && selected?.action === "add"
          ? m.project_ownership_add()
          : m.project_ownership_send()}
    </Button>
  {/snippet}
</EditorDialog>
