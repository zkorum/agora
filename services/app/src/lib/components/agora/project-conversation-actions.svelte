<script lang="ts">
  import type { Snippet } from "svelte";

  import { type DraftType, draftTypes } from "#lib/api/agora/projects.js";
  import type { VisibilityMethod } from "#lib/api/results-visibility.js";
  import * as m from "#lib/paraglide/messages.js";
  import { getDisplayLocale } from "$components/shared/display-language-navigation.js";
  import { compatibleLinkedSource } from "$logic/agora/linked-conversation.js";
  import { participantConversationHref } from "$logic/agora/participant-paths.js";
  import ConversationActionMenu from "$ui/agora/conversation-action-menu.svelte";
  import type { CloseActionMenu } from "$ui/agora/view-types.js";
  import Button from "$ui/shared/button.svelte";
  import { conversationKinds } from "$ui/shared/conversation-kinds.js";
  import Icon from "$ui/shared/icon.svelte";

  import ManagementLivePageLink from "./management-live-page-link.svelte";
  import type { ActivityLifecycleAction } from "./management-toolbar.js";
  import ParticipantShareActions from "./participant-share-actions.svelte";
  import PublishedActivityLifecycle from "./published-activity-lifecycle.svelte";

  let {
    title,
    sourceType,
    canCreate,
    oncreate,
    published,
    children: cardActions,
  }: {
    title: string;
    sourceType: DraftType | undefined;
    canCreate: boolean;
    oncreate: (targetType: DraftType) => void;
    published?: {
      conversationSlugId: string;
      publicSlug?: string;
      expandsVisibility?: boolean;
      method: VisibilityMethod | undefined;
      isClosed: boolean;
      readFresh: () => Promise<
        { projectSlugId: string; isClosed: boolean } | undefined
      >;
    };
    children: Snippet<[close: CloseActionMenu]>;
  } = $props();
  const href = $derived(
    published &&
      participantConversationHref({
        conversationSlugId: published.conversationSlugId,
        publicSlug: published.publicSlug,
        locale: getDisplayLocale(),
      }),
  );
</script>

{#snippet menu(lifecycle?: ActivityLifecycleAction)}
  <ConversationActionMenu
    label={m.project_conversation_actions_title({ title })}
    mobilePresentation="popover"
  >
    {#snippet trigger()}
      <span
        class="grid size-11 place-items-center text-ink-light"
        aria-hidden="true"
      >
        <Icon name="more" size={18} />
      </span>
    {/snippet}
    {#snippet children(open: boolean, close: CloseActionMenu)}
      {#if href}
        <ManagementLivePageLink
          {href}
          class="
            min-h-11 w-full justify-start gap-3 text-start
            [&&]:px-3 [&&]:whitespace-normal
          "
          iconClass="size-4 shrink-0"
        />
        <ParticipantShareActions
          {open}
          variant="card"
          url={open ? new URL(href, location.origin).href : undefined}
          onclose={() => {
            close();
          }}
        />
        {#if published?.method}
          <hr class="my-1 border-sky-lighter" />
        {/if}
      {/if}
      {#each draftTypes as targetType (targetType)}
        {#if sourceType && compatibleLinkedSource({ sourceType, targetType })}
          <Button
            variant="quiet"
            size="control"
            class="
              min-h-11 w-full justify-start gap-3 text-start
              [&&]:px-3 [&&]:whitespace-normal
            "
            aria-haspopup="dialog"
            disabled={!canCreate}
            onclick={() => {
              close(() => {
                oncreate(targetType);
              });
            }}
          >
            <Icon name={targetType} size={16} />
            {targetType === "gathering"
              ? m.linked_conversation_project_create_amendment()
              : m.linked_create_target({
                  activity: conversationKinds[targetType].label(),
                })}
          </Button>
        {/if}
      {/each}
      {@render cardActions(close)}
      {#if lifecycle}
        <hr class="my-1 border-sky-lighter" />
        <Button
          variant="quiet"
          size="control"
          class="
            min-h-11 w-full justify-start gap-3 text-start
            [&&]:px-3 [&&]:whitespace-normal
          "
          aria-haspopup={lifecycle.status === "unknown" ? undefined : "dialog"}
          disabled={lifecycle.busy}
          onclick={() => {
            close(lifecycle.changeLifecycle);
          }}
        >
          <span
            class={[
              lifecycle.status === "unknown"
                ? "icon-[lucide--refresh-cw]"
                : lifecycle.status === "closed"
                  ? "icon-[lucide--lock-open]"
                  : "icon-[lucide--lock]",
              "size-4 shrink-0",
            ]}
            aria-hidden="true"
          ></span>
          {lifecycle.status === "unknown"
            ? m.project_create_check_again()
            : lifecycle.status === "closed"
              ? m.project_conversation_actions_reopen()
              : m.project_conversation_actions_close()}
        </Button>
      {/if}
    {/snippet}
  </ConversationActionMenu>
{/snippet}

{#if published?.method}
  <PublishedActivityLifecycle
    {title}
    method={published.method}
    conversationSlugId={published.conversationSlugId}
    isClosed={published.isClosed}
    expandsVisibility={published.expandsVisibility}
    readFresh={published.readFresh}
    trigger={menu}
  />
{:else}
  {@render menu()}
{/if}
