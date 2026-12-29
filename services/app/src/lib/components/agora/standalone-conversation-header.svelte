<script lang="ts">
  import { createInfiniteQuery, useQueryClient } from "@tanstack/svelte-query";
  import type { Snippet } from "svelte";

  import { refreshConversationView } from "#lib/api/activity-report-cache.js";
  import type { ConversationPage } from "#lib/api/conversation-page-query.js";
  import type { Client } from "#lib/api/generated/client/index.js";
  import { participantProjectPageOptions } from "#lib/api/participant-project-page.js";
  import type { ReadingText } from "#lib/api/participant-translation.js";
  import type { Locale } from "#lib/paraglide/runtime.js";
  import { snapshot } from "$app/navigation";
  import {
    participantConversationHref,
    participantProjectHref,
  } from "$logic/agora/participant-paths.js";
  import { projectInvitationAddress } from "$logic/agora/project-publication.js";
  import type { StandaloneConversationVisit } from "$state/agora/local-participation-history.js";
  import { createGuestVisitRecorder } from "$state/agora/participation-history.svelte.js";
  import { getWorkspaceProjects } from "$state/agora/workspace-projects.svelte.js";
  import ConversationBadge from "$ui/agora/conversation-badge.svelte";
  import LinkedConversationCard from "$ui/agora/linked-conversation-card.svelte";
  import ParticipantPageHeading from "$ui/agora/participant-page-heading.svelte";
  import RichTextDisplay from "$ui/agora/rich-text-display.svelte";
  import Button from "$ui/shared/button.svelte";
  import ExpandableText from "$ui/shared/expandable-text.svelte";
  import Icon from "$ui/shared/icon.svelte";
  import RefreshButton from "$ui/shared/refresh-button.svelte";

  import { htmlToCountedText } from "../../../../../shared/src/richText.js";
  import AbuseMenu from "./abuse-menu.svelte";
  import AccountVisit from "./account-visit.svelte";
  import ParticipantProjectCredits from "./participant-project-credits.svelte";
  import ParticipantTranslation from "./participant-translation.svelte";
  import SubscriptionBell from "./subscription-bell.svelte";
  import { getWorkspaceTitleObserver } from "./workspace-page-header.js";

  let {
    conversation,
    client,
    publicSlug,
    confirmed,
    locale,
    embeddedActivityHref,
    embeddedPolis,
    refresh,
  }: {
    conversation: ConversationPage;
    client: Client | undefined;
    publicSlug?: string;
    confirmed: boolean;
    embeddedActivityHref?: string;
    embeddedPolis: boolean;
    locale: Locale;
    refresh: () => Promise<{ isError: boolean }>;
  } = $props();
  const context = getWorkspaceProjects();
  const embedded = $derived(embeddedActivityHref !== undefined);
  const cache = useQueryClient();
  const observeTitle = getWorkspaceTitleObserver();
  const branding = createInfiniteQuery(() => ({
    ...participantProjectPageOptions({
      client,
      projectAddress: conversation.publicProjectSlug ?? "",
      locale,
      search: "",
    }),
    enabled: !embedded && !!client && !!conversation.publicProjectSlug,
  }));
  const overview = $derived(branding.data?.pages[0]);
  const project = $derived(
    overview?.kind === "overview" ? overview.data.project : undefined,
  );
  // A gradient alone can mean the image was removed. Only a newer overview
  // should override it; older conversation responses omit both banner fields.
  const banner = $derived(
    conversation.publicProjectSlug &&
      overview?.kind === "overview" &&
      (overview.readStartedAt > conversation.readStartedAt ||
        (conversation.bannerImageUrl === undefined &&
          conversation.bannerGradient === undefined))
      ? overview.data.project
      : conversation,
  );
  const projectAddress = $derived(
    conversation.publicProjectSlug ??
      (conversation.projectSlugId &&
        projectInvitationAddress(conversation.projectSlugId)),
  );
  const projectHref = $derived(
    !embedded && projectAddress
      ? participantProjectHref(projectAddress)
      : undefined,
  );
  function linkedHref(conversationSlugId: string | undefined) {
    if (!embedded && conversationSlugId)
      return participantConversationHref({
        conversationSlugId,
        publicSlug: conversation.publicProjectSlug,
        locale,
      });
  }
  const presentation = $derived(conversation.presentation);
  const kind = $derived(presentation.conversationType);
  const method = $derived<StandaloneConversationVisit["method"]>(
    presentation.conversationType === "prioritizing"
      ? presentation.prioritizationType === "qv"
        ? "qv"
        : presentation.comparisonMethod
      : undefined,
  );
  const status = $derived<StandaloneConversationVisit["status"]>(
    conversation.isClosed ? "closed" : "open",
  );
  const content = $derived(conversation.displayContent.content);
  let expanded = $state(false);
  snapshot({
    id: "activity-description",
    capture: () => expanded,
    restore: (saved: boolean) => (expanded = saved),
    reset: () => (expanded = false),
  });

  const recordGuestVisit = createGuestVisitRecorder(
    () => context.participationHistory,
  );
  function recordRenderedActivity() {
    if (embedded || !confirmed) return;
    const visit = {
      conversationSlugId: conversation.conversationSlugId,
      title: content.title,
      projectTitle: conversation.projectTitle,
      projectAddress,
      description: content.body ? htmlToCountedText(content.body) : undefined,
      kind,
      method,
      status,
    };
    recordGuestVisit((history) => {
      history.recordStandalone(visit);
    });
  }
</script>

<header
  class={["grid min-w-0 grid-cols-1", embeddedPolis ? "gap-1" : "gap-2"]}
  {@attach recordRenderedActivity}
>
  {#if confirmed && !embedded}
    {#key conversation.conversationSlugId}
      <AccountVisit
        target={{
          kind: "activity",
          conversationSlugId: conversation.conversationSlugId,
        }}
      />
    {/key}
  {/if}
  <ParticipantTranslation
    text={{ title: content.title, bodyHtml: content.body }}
    translation={confirmed ? conversation.translation : undefined}
    subject={{
      kind: "conversation",
      conversationSlugId: conversation.conversationSlugId,
      publicSlug,
    }}
    readScope={JSON.stringify([
      "activity",
      publicSlug,
      conversation.conversationSlugId,
    ])}
    sourceLanguageLabel={conversation.displayContent.translationControl
      ?.sourceLanguageLabel}
    {locale}
    {refresh}
  >
    {#snippet children(text: ReadingText, control: Snippet)}
      {#snippet details()}
        {#if text.bodyHtml}
          <RichTextDisplay html={text.bodyHtml} />
        {/if}
      {/snippet}
      <ParticipantPageHeading
        title={text.title}
        compact={embeddedPolis}
        details={text.bodyHtml ? details : undefined}
        bind:expanded
        showCover={!embedded}
        coverImageSrc={banner.bannerImageUrl}
        bannerGradient={banner.bannerGradient}
        titleRegionAttachment={observeTitle({
          title: text.title,
          parentTitle: conversation.projectTitle,
          parentHref: projectHref,
          embeddedActivityHref,
          activity: kind === "prioritizing" ? { kind, method } : { kind },
        })}
      >
        {#snippet badges()}
          <ConversationBadge {kind} {method} />
        {/snippet}
        {#snippet titleAction()}
          {#if confirmed}
            <RefreshButton
              onrefresh={() =>
                refreshConversationView({
                  cache,
                  conversationSlugId: conversation.conversationSlugId,
                  audience: "participant",
                })}
            />
          {/if}
          <span
            role="status"
            aria-live={confirmed ? "polite" : "off"}
            class="
              flex min-w-0 wrap-anywhere
              [&>span]:whitespace-normal
            "
          >
            <ConversationBadge {status} />
          </span>
          {#if confirmed}
            {#if !embedded}
              {#key conversation.conversationSlugId}
                <SubscriptionBell
                  target={{
                    kind: "activity",
                    conversationSlugId: conversation.conversationSlugId,
                  }}
                  title={text.title}
                />
              {/key}
            {/if}
            <AbuseMenu
              target={{
                kind: "conversation",
                conversationSlugId: conversation.conversationSlugId,
                sourceVersion: conversation.displayContent.sourceVersion,
              }}
              displayedText={[text.title, text.bodyHtml].join("\n")}
            />
          {/if}
        {/snippet}
      </ParticipantPageHeading>
      {#if !embeddedPolis && text.bodyHtml}
        <div dir="auto" class="text-ink-light">
          <ExpandableText lines={3} bind:expanded
            >{@render details()}</ExpandableText
          >
        </div>
      {/if}
      {@render control()}
    {/snippet}
  </ParticipantTranslation>
  {#if conversation.linkedConversation ?? conversation.followUpConversations?.length}
    <div class="mt-1 flex min-w-0 flex-wrap gap-2">
      {#if conversation.linkedConversation}
        {@const source = conversation.linkedConversation}
        <LinkedConversationCard
          kind={source.conversationType}
          title={source.title}
          href={linkedHref(source.conversationSlugId)}
        />
      {/if}
      {#each conversation.followUpConversations ?? [] as followUp (followUp.conversationSlugId)}
        <LinkedConversationCard
          followUp
          kind={followUp.conversationType}
          title={followUp.title}
          href={linkedHref(followUp.conversationSlugId)}
        />
      {/each}
    </div>
  {/if}
  {#if !embedded && conversation.projectTitle}
    <div
      class="
        @container/credits mt-2 flex min-w-0 flex-wrap items-center
        justify-between gap-2 text-sm text-ink-light
      "
    >
      {#if project}
        <ParticipantProjectCredits
          attributions={project.attributions}
          contact={project.contact}
          source="public-header"
          reportProject={confirmed && conversation.publicProjectSlug
            ? {
                projectAddress: conversation.publicProjectSlug,
                sourceVersion: project.sourceVersion,
              }
            : undefined}
        />
      {/if}
      {#if projectHref}
        <Button
          href={projectHref}
          variant="unstyled"
          class="
            inline-flex min-h-10 min-w-0 items-center gap-2 rounded-md
            text-start wrap-anywhere
            hover:text-primary-dark hover:underline
          "
        >
          <Icon name="folder" size={16} /><bdi>{conversation.projectTitle}</bdi>
          <Icon name="chevronForward" size={16} />
        </Button>
      {:else}
        <bdi class="wrap-anywhere">{conversation.projectTitle}</bdi>
      {/if}
    </div>
  {/if}
</header>
