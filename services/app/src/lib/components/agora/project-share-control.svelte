<script lang="ts">
  import type { ListingChange, ShareSettings } from "#lib/api/project-share.js";
  import * as m from "#lib/paraglide/messages.js";
  import { browser } from "$app/env";
  import { afterNavigate } from "$app/navigation";
  import { participantProjectHref } from "$logic/agora/participant-paths.js";
  import {
    projectInvitationAddress,
    suggestPublicProjectSlug,
  } from "$logic/agora/project-publication.js";
  import Button from "$ui/shared/button.svelte";
  import Icon from "$ui/shared/icon.svelte";
  import Popover from "$ui/shared/popover.svelte";
  import Spinner from "$ui/shared/spinner.svelte";
  import Tabs, { type Tab } from "$ui/shared/tabs.svelte";

  import { publicProjectSlugSchema } from "../../../../../shared/src/types/project-links.js";
  import ParticipantShareActions from "./participant-share-actions.svelte";
  import ProjectAddressField from "./project-address-field.svelte";

  type ShareTab = "share" | "publish";
  interface LiveShare {
    project: Extract<ShareSettings, { shareable: true }> | undefined;
    projectTitle: string;
    readFailed: boolean;
    oncheck: () => Promise<boolean>;
    pending: boolean;
    onDirectoryVisibilityChange: (change: ListingChange) => Promise<boolean>;
  }

  let {
    direction,
    open = $bindable(false),
    ...source
  }: LiveShare & {
    open?: boolean;
    direction: "ltr" | "rtl";
  } = $props();

  let qrUrl = $state<string>();
  afterNavigate(() => {
    open = false;
    qrUrl = undefined;
  });
  let tab = $state<ShareTab>("share");
  let draftSlug = $state("");
  let editingAddress = $state<string>();
  const publicSlug = $derived(
    editingAddress ? draftSlug : (source.project?.publicSlug ?? draftSlug),
  );
  let showInvitation = $state(false);
  const validSlug = $derived(
    publicProjectSlugSchema.safeParse(publicSlug).success,
  );
  let failed = $state(false);
  let submitting = $state(false);
  let triggerRef = $state<HTMLButtonElement | null>(null);
  let opening = 0;
  const listed = $derived(source.project?.directoryVisibility === "listed");
  const publicationBlocked = $derived(submitting || source.pending);
  const tabs = $derived<readonly Tab<ShareTab>[]>([
    { value: "share", label: m.project_detail_share() },
    {
      value: "publish",
      label: m.project_workspace_publish_tab(),
      status: { label: m.project_workspace_published(), active: listed },
    },
  ]);

  function handleOpenChange(next: boolean): void {
    if (!next) return;
    opening += 1;
    tab = "share";
    draftSlug = suggestPublicProjectSlug(source.projectTitle);
    editingAddress = undefined;
    showInvitation = false;
    failed = false;
    // Bits UI restores the element focused on open, including when a tap
    // doesn't focus the trigger by default.
    triggerRef?.focus({ preventScroll: true });
  }

  function selectTab(value: ShareTab): void {
    tab = value;
    showInvitation = false;
  }

  async function retryRead() {
    const submissionOpening = opening;
    const confirmed = await source.oncheck();
    if (open && opening === submissionOpening) {
      failed = !confirmed;
      if (confirmed && draftSlug === source.project?.publicSlug)
        editingAddress = undefined;
    }
  }

  async function changeDirectoryVisibility(
    kind: ListingChange["kind"],
  ): Promise<void> {
    if (publicationBlocked || (kind !== "unpublish" && !validSlug)) return;
    let change: ListingChange;
    if (kind === "rename") {
      if (
        !editingAddress ||
        publicSlug === editingAddress ||
        editingAddress !== source.project?.publicSlug
      )
        return;
      change = { kind, publicSlug, expectedPublicSlug: editingAddress };
    } else {
      change = kind === "publish" ? { kind, publicSlug } : { kind };
    }
    const submissionOpening = opening;
    failed = false;
    submitting = true;
    let saved: boolean;
    try {
      saved = await source.onDirectoryVisibilityChange(change);
    } catch {
      saved = false;
    } finally {
      submitting = false;
    }
    if (open && opening === submissionOpening) {
      failed = !saved;
      if (saved) editingAddress = undefined;
    }
  }
</script>

{#snippet linkActions(permanent: boolean)}
  {#if source.project}
    {@const address = permanent
      ? projectInvitationAddress(source.project.projectSlugId)
      : source.project.publicSlug}
    {#if address}
      {@const href = participantProjectHref(address)}
      {@const url = browser ? new URL(href, location.origin).href : undefined}
      <ParticipantShareActions
        {url}
        {open}
        variant="workspace"
        onclose={() => (open = false)}
        onqr={() => (qrUrl = url)}
      />
      <Button
        {href}
        target="_blank"
        rel="noopener noreferrer"
        variant="quiet"
        size="control">{m.project_workspace_view_live_page()}</Button
      >
    {/if}
  {/if}
{/snippet}

{#snippet sharePanel()}
  <div class="grid gap-3 px-4 pt-3 pb-4 wrap-anywhere">
    {#if listed && !showInvitation}{@render linkActions(false)}{/if}
    <Button
      variant="neutral"
      size="control"
      aria-expanded={showInvitation}
      onclick={() => (showInvitation = !showInvitation)}
    >
      {m.project_workspace_invitation_link()}
    </Button>
    {#if showInvitation}
      <p class="text-sm text-ink-light"
        >{m.project_workspace_invitation_notice()}</p
      >
      {@render linkActions(true)}
    {/if}
  </div>
{/snippet}

<Popover
  label={m.project_workspace_share_title()}
  contentProps={{
    dir: direction,
    class: "w-[334px] max-w-[calc(100vw-2rem)]",
    collisionPadding: 16,
  }}
  bind:open
  bind:triggerRef
  onOpenChange={handleOpenChange}
>
  {#snippet trigger()}
    <Icon name="link" size={16} />
    {m.project_detail_share()}
  {/snippet}

  {#if source.readFailed}
    <div class="grid gap-2 p-3" role="status">
      {m.project_workspace_publication_error()}
      <Button variant="neutral" size="control" onclick={retryRead}
        >{m.auth_retry()}</Button
      >
    </div>
  {/if}
  {#if source.project}
    {@const project = source.project}
    <Tabs
      value={tab}
      onValueChange={selectTab}
      {tabs}
      rootProps={{ dir: direction }}
      label={m.project_workspace_share_title()}
    >
      {#snippet panel(value)}
        {#if value === "share"}
          {@render sharePanel()}
        {:else}
          <div class="grid gap-3 px-4 pt-3 pb-4 text-sm wrap-anywhere">
            {#if !listed}
              <div
                class="
                  grid justify-items-center gap-1.5 px-1 pt-2 pb-1 text-center
                "
              >
                <span
                  class="
                    mb-1 grid size-11 place-items-center rounded-xl
                    bg-primary-lightest text-primary-dark
                  "><Icon name="globe" size={24} /></span
                >
                <h2 class="text-lg font-[650] text-ink-darker">
                  {m.project_workspace_explore_prompt()}
                </h2>
                <p class="text-ink-light">
                  {m.project_workspace_explore_description()}
                </p>
              </div>
            {/if}
            <ProjectAddressField
              bind:value={
                () => publicSlug, (value: string) => (draftSlug = value)
              }
              readonly={publicationBlocked ||
                (!!project.publicSlug && !editingAddress)}
            />
            {#if editingAddress}
              <p>{m.project_workspace_rename_warning()}</p>
              <div class="flex flex-wrap gap-2">
                <Button
                  size="control"
                  variant="solid"
                  disabled={publicationBlocked ||
                    !validSlug ||
                    publicSlug === editingAddress ||
                    editingAddress !== project.publicSlug}
                  onclick={() => changeDirectoryVisibility("rename")}
                  >{m.project_workspace_rename()}</Button
                >
                <Button
                  size="control"
                  variant="neutral"
                  disabled={publicationBlocked}
                  onclick={() => {
                    editingAddress = undefined;
                    failed = false;
                  }}>{m.project_create_cancel()}</Button
                >
                {#if listed && project.publicSlug}
                  <Button
                    href={participantProjectHref(project.publicSlug)}
                    target="_blank"
                    rel="noopener noreferrer"
                    variant="quiet"
                    size="control"
                  >
                    <span
                      class="icon-[lucide--external-link] size-4"
                      aria-hidden="true"
                    ></span>
                    {m.project_workspace_view_live_page()}
                  </Button>
                {/if}
              </div>
            {:else if project.publicSlug}
              <Button
                size="control"
                variant="neutral"
                disabled={publicationBlocked}
                onclick={() => {
                  editingAddress = project.publicSlug;
                  draftSlug = project.publicSlug ?? "";
                  failed = false;
                }}>{m.project_workspace_rename()}</Button
              >
            {/if}
            <div
              class="
                flex items-start gap-2 rounded-lg bg-sky-lightest px-3 py-2.5
                text-xs/none-base text-ink-light
              "
              role="status"
            >
              <span
                class={[
                  "size-4 flex-none",
                  listed
                    ? "icon-[lucide--circle-check] text-green-darkest"
                    : "icon-[lucide--info]",
                ]}
                aria-hidden="true"
              ></span>
              <div>
                {#if listed}
                  <p class="mb-0.5 text-sm font-semibold text-ink-dark">
                    {m.project_workspace_published()}
                  </p>
                {/if}
                <p>
                  {listed
                    ? m.project_workspace_published_description()
                    : m.project_workspace_unpublished_description()}
                </p>
              </div>
            </div>
            {#if failed}
              <p role="alert" class="text-red-darkest">
                {m.project_workspace_publication_error()}
              </p>
            {/if}
            {#if !editingAddress}
              <div class="flex flex-wrap gap-2" aria-busy={submitting}>
                {#if listed && project.publicSlug === undefined}
                  <!-- A legacy listing can predate its first reserved public address. -->
                  <Button
                    variant="solid"
                    size="control"
                    disabled={publicationBlocked || !validSlug}
                    onclick={() => changeDirectoryVisibility("publish")}
                    >{m.project_workspace_settings_save()}</Button
                  >
                {/if}
                <Button
                  variant={listed ? "neutral" : "solid"}
                  size="control"
                  class="
                    min-w-0 flex-[1_1_7.5rem] whitespace-normal
                    aria-disabled:cursor-wait aria-disabled:opacity-60
                  "
                  aria-disabled={publicationBlocked ||
                    (!listed && !validSlug) ||
                    undefined}
                  onclick={() =>
                    changeDirectoryVisibility(listed ? "unpublish" : "publish")}
                >
                  {#if submitting}<Spinner />{/if}
                  {listed
                    ? m.project_workspace_unpublish()
                    : m.project_workspace_publish()}
                </Button>
                {#if listed && project.publicSlug}
                  <Button
                    href={participantProjectHref(project.publicSlug)}
                    target="_blank"
                    rel="noopener noreferrer"
                    variant="neutral"
                    size="control"
                    >{m.project_workspace_view_live_page()}</Button
                  >
                {/if}
              </div>
            {/if}
          </div>
        {/if}
      {/snippet}
    </Tabs>
  {:else if !source.readFailed}
    <p class="p-3" aria-busy="true">{m.selector_loading()}</p>
  {/if}
</Popover>

{#if qrUrl}
  <ParticipantShareActions
    variant="qr"
    url={qrUrl}
    open
    onclose={() => (qrUrl = undefined)}
  />
{/if}
