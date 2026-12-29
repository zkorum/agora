<script lang="ts">
  import type { Snippet } from "svelte";

  import * as m from "#lib/paraglide/messages.js";
  import { getTextDirection, localizeHref } from "#lib/paraglide/runtime.js";
  import LanguageSwitcher from "$components/shared/language-switcher.svelte";
  import { participantConversationHref } from "$logic/agora/participant-paths.js";
  import {
    type ParticipantOwner,
    provideParticipantState,
  } from "$state/agora/workspace-projects.svelte.js";
  import ConversationActionMenu from "$ui/agora/conversation-action-menu.svelte";
  import { signInEntry } from "$ui/agora/sign-in-entry.js";
  import {
    participantHeaderMotion,
    participantPaneMotion,
    workspaceActionPlacement,
  } from "$ui/agora/workspace-action-placement.js";
  import { createWorkspaceScroll } from "$ui/agora/workspace-scroll.svelte.js";
  import Button from "$ui/shared/button.svelte";

  import {
    createAnalysisNavigation,
    provideAnalysisNavigation,
  } from "./analysis-navigation.js";
  import type { WorkspaceSessionControls } from "./view-types.js";
  import { provideEmbeddedActivityHref } from "./workspace-page-header.js";

  let {
    auth,
    participantOwner,
    conversationSlugId,
    preview,
    children,
  }: {
    auth: WorkspaceSessionControls;
    participantOwner: ParticipantOwner | undefined;
    conversationSlugId: string;
    preview: boolean;
    children: Snippet;
  } = $props();

  provideParticipantState({
    owner: () => participantOwner,
    scope: () => auth.historyScope(),
  });
  provideAnalysisNavigation(
    createAnalysisNavigation(() => participantOwner?.userId),
  );
  let activityHref = $state<string>();
  provideEmbeddedActivityHref((next) => (activityHref = next));
  const href = $derived(
    activityHref ?? participantConversationHref({ conversationSlugId }),
  );
  const scroll = createWorkspaceScroll();
  const loginLabel = $derived(signInEntry(auth.guest !== undefined).label);
  const identity = $derived(
    auth.account?.username ??
      (participantOwner?.accountStatus === "guest"
        ? m.statement_author_guest()
        : m.settings_account_details()),
  );
</script>

<div
  class="group/participant flex h-(--viewport-height) flex-col overflow-clip"
  data-participant-shell
  data-header-hidden={scroll.hideHeader ? "" : undefined}
>
  <main
    id="main-content"
    tabindex="-1"
    dir={getTextDirection()}
    inert={preview}
    data-scrolling-away={scroll.hideAction ? "" : undefined}
    onscroll={(event) => {
      scroll.update({ pane: event.currentTarget });
    }}
    class={[
      `
        relative min-h-0 flex-1 bg-sky-off-white text-ink-dark
        max-md:has-data-workspace-floating-action:pb-(--workspace-action-padding)
        any-pointer-coarse:overscroll-y-contain
      `,
      preview ? "overflow-hidden" : "overflow-auto",
      participantHeaderMotion,
      participantPaneMotion,
      workspaceActionPlacement,
    ]}
  >
    <header
      class="
        mx-auto flex max-w-240 flex-wrap items-center gap-1 border-b
        border-sky-light px-3 py-0.5 text-sm
      "
    >
      <Button
        variant="unstyled"
        class="me-auto font-semibold"
        {href}
        target="_blank"
        rel="noopener noreferrer"
        aria-label={m.embed_open()}
      >
        {m.brand_name()} ↗
      </Button>
      <LanguageSwitcher variant="compact" />
      {#if !auth.accountStatus && !auth.sessionUnavailable && !participantOwner?.userId}
        <Button
          variant="quiet"
          size="control"
          href={`${href}?login=1`}
          target="_blank"
          rel="noopener noreferrer">{loginLabel} ↗</Button
        >
      {/if}
      <ConversationActionMenu label={identity}>
        {#snippet trigger()}
          {#if participantOwner?.userId}
            <bdi class="max-w-36 truncate">{identity}</bdi> ▾
          {:else}
            <span class="icon-[lucide--ellipsis] size-5" aria-hidden="true"
            ></span>
          {/if}
        {/snippet}
        <div class="grid gap-1">
          {#if participantOwner?.accountStatus === "guest"}
            <Button
              variant="solid"
              href={`${href}?login=1`}
              target="_blank"
              rel="noopener noreferrer">{loginLabel} ↗</Button
            >
          {/if}
          <Button
            variant="quiet"
            {href}
            target="_blank"
            rel="noopener noreferrer">{m.embed_open()} ↗</Button
          >
          <Button
            variant="quiet"
            href={localizeHref("/legal/privacy")}
            target="_blank"
            rel="noopener noreferrer">{m.settings_privacy_policy()} ↗</Button
          >
          <Button
            variant="quiet"
            href={localizeHref("/legal/terms")}
            target="_blank"
            rel="noopener noreferrer">{m.settings_terms_of_service()} ↗</Button
          >
          {#if auth.accountActions}
            <Button variant="quiet" onclick={auth.accountActions.logout}
              >{m.app_account_logout()}</Button
            >
          {/if}
        </div>
      </ConversationActionMenu>
    </header>
    {#if !preview}{@render auth.workspaceStatus?.()}{/if}
    {#if typeof auth.accountStatus === "function"}
      {@render auth.accountStatus(false)}
    {:else if !preview && auth.sessionUnavailable}
      <p role="status" class="p-3 text-center"
        >{m.embed_unavailable()}
        {#if auth.retrySession}
          <Button variant="quiet" onclick={auth.retrySession}
            >{m.auth_retry()}</Button
          >
        {/if}
        <Button
          variant="neutral"
          {href}
          target="_blank"
          rel="noopener noreferrer">{m.embed_open()} ↗</Button
        >
      </p>
    {/if}
    {@render children()}
  </main>
</div>
