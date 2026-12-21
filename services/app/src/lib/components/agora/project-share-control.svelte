<script lang="ts">
  import type { Snippet } from "svelte";

  import type { ListingChange, ShareSettings } from "#lib/api/project-share.js";
  import * as m from "#lib/paraglide/messages.js";
  import { getTextDirection } from "#lib/paraglide/runtime.js";
  import { participantProjectHref } from "$logic/agora/participant-paths.js";
  import {
    projectInvitationAddress,
    suggestPublicProjectSlug,
  } from "$logic/agora/project-publication.js";
  import Button from "$ui/shared/button.svelte";
  import Icon from "$ui/shared/icon.svelte";
  import Tabs, { type Tab } from "$ui/shared/tabs.svelte";

  import { publicProjectSlugSchema } from "../../../../../shared/src/types/project-links.js";
  import ManagementLivePageLink from "./management-live-page-link.svelte";
  import ManagementSharePopover from "./management-share-popover.svelte";
  import ProjectAddressField from "./project-address-field.svelte";

  type ShareTab = "share" | "publish";
  let {
    project,
    projectTitle,
    feedback,
    blocked,
    submitting,
    onopen,
    onDirectoryVisibilityChange,
  }: {
    project: Extract<ShareSettings, { shareable: true }> | undefined;
    projectTitle: string;
    feedback: Snippet;
    blocked: boolean;
    submitting: ListingChange["kind"] | "retry" | undefined;
    onopen: () => void;
    onDirectoryVisibilityChange: (change: ListingChange) => Promise<void>;
  } = $props();

  let popover = $state.raw<{
    activeSurface(): "menu" | "qr" | undefined;
  }>();
  export function activeSurface() {
    return popover?.activeSurface();
  }

  let tab = $state<ShareTab>("share");
  let draftSlug = $state("");
  const listed = $derived(project?.directoryVisibility === "listed");
  // A reserved address stops resolving when the project is unlisted.
  // A listed project must never fall back to its permanent invitation.
  const address = $derived(
    listed
      ? project?.publicSlug
      : project && projectInvitationAddress(project.projectSlugId),
  );
  const publicSlug = $derived(project?.publicSlug ?? draftSlug);
  const validSlug = $derived(
    publicProjectSlugSchema.safeParse(publicSlug).success,
  );
  const tabs = $derived<readonly Tab<ShareTab>[]>([
    { value: "share", label: m.project_detail_share() },
    {
      value: "publish",
      label: m.project_workspace_publish_tab(),
      status: { label: m.project_workspace_published(), active: listed },
    },
  ]);
  function publish() {
    if (project && !blocked && validSlug)
      void onDirectoryVisibilityChange({ kind: "publish", publicSlug });
  }
</script>

<ManagementSharePopover
  title={projectTitle}
  destination={{ kind: "project", address, publishing: tab === "publish" }}
  bind:this={popover}
  onopen={() => {
    tab = "share";
    draftSlug = suggestPublicProjectSlug(projectTitle);
    onopen();
  }}
>
  {#snippet children(links: Snippet)}
    <!-- Keep the tab stop available while the first share read is pending. -->
    <Tabs
      value={tab}
      onValueChange={(value: ShareTab) => (tab = value)}
      {tabs}
      rootProps={{ dir: getTextDirection() }}
      label={m.project_workspace_share_title()}
    >
      {#snippet panel(value)}
        {@render feedback()}
        {#if project}
          {@const current = project}
          {#if value === "share"}
            <div class="grid gap-0.5 p-1 wrap-anywhere">
              {#if address}
                {@render links()}
              {:else}
                <!-- Older listings can predate the first public slug. -->
                <Button
                  variant="quiet"
                  size="control"
                  class="whitespace-normal"
                  onclick={() => (tab = "publish")}
                >
                  <Icon name="link" />{m.project_workspace_public_address()}
                </Button>
              {/if}
            </div>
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
                    "
                  >
                    <Icon name="globe" size={24} />
                  </span>
                  <h2 class="text-lg font-[650] text-ink-darker">
                    {m.project_workspace_explore_prompt()}
                  </h2>
                  <p class="text-ink-light"
                    >{m.project_workspace_explore_description()}</p
                  >
                </div>
              {/if}
              {#if !current.publicSlug}
                <ProjectAddressField
                  bind:value={draftSlug}
                  readonly={blocked}
                />
              {:else if !listed}
                <p>
                  {m.project_workspace_public_address()}
                  <code dir="ltr" class="block">{current.publicSlug}</code>
                </p>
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
                    <p class="mb-0.5 text-sm font-semibold text-ink-dark"
                      >{m.project_workspace_published()}</p
                    >
                  {/if}
                  <p
                    >{listed
                      ? m.project_workspace_published_description()
                      : m.project_workspace_unpublished_description()}</p
                  >
                </div>
              </div>
              <div class="flex flex-wrap gap-2">
                {#if !listed || !current.publicSlug}
                  <Button
                    variant="solid"
                    size="control"
                    class="flex-1 whitespace-normal"
                    loading={submitting === "publish"}
                    disabled={(blocked && submitting !== "publish") ||
                      !validSlug}
                    onclick={publish}
                    >{listed
                      ? m.project_workspace_settings_save()
                      : m.project_workspace_publish()}</Button
                  >
                {/if}
                {#if listed}
                  <Button
                    variant="neutral"
                    size="control"
                    class="flex-1 whitespace-normal"
                    loading={submitting === "unpublish"}
                    disabled={blocked && submitting !== "unpublish"}
                    onclick={() =>
                      onDirectoryVisibilityChange({ kind: "unpublish" })}
                    >{m.project_workspace_unpublish()}</Button
                  >
                  {#if current.publicSlug}
                    <ManagementLivePageLink
                      href={participantProjectHref(current.publicSlug)}
                      variant="neutral"
                      class="flex-1 whitespace-normal"
                    />
                  {/if}
                {/if}
              </div>
            </div>
          {/if}
        {/if}
      {/snippet}
    </Tabs>
  {/snippet}
</ManagementSharePopover>
