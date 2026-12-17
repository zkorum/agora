<script lang="ts">
  import { createQuery, useQueryClient } from "@tanstack/svelte-query";
  import { untrack } from "svelte";

  import { hasHttpStatus } from "#lib/api/api-request-error.js";
  import {
    clearUnavailableEmailUpdates,
    projectEmailUpdateKey,
    type ProjectEmailUpdateScope,
    projectEmailWorkspaceOptions,
  } from "#lib/api/project-email-update.js";
  import {
    isTransientReadFailure,
    showReadRetry,
  } from "#lib/api/safe-read-retry.js";
  import * as m from "#lib/paraglide/messages.js";
  import { afterNavigate, goto } from "$app/navigation";
  import { page } from "$app/state";
  import { getDisplayLocale } from "$components/shared/display-language-navigation.js";
  import Button from "$ui/shared/button.svelte";
  import Skeleton from "$ui/shared/skeleton.svelte";
  import { showStatusToast } from "$ui/shared/toast.js";

  import {
    emailUpdateHref,
    isPreviousEmailUpdatePage,
    liveEmailUpdateBookmark,
  } from "./email-update-navigation.js";
  import LiveEmailUpdateComposer from "./live-email-update-composer.svelte";
  import LiveEmailUpdateHistory from "./live-email-update-history.svelte";
  import {
    manageHref,
    managementProjectSlugHref,
  } from "./management-navigation.js";
  import { isSameTabClick } from "./organization-navigation.js";
  import { getProjectManagementList } from "./project-management-list.js";
  import { getProjectManagementSession } from "./project-management-session.js";
  import WorkspacePageHeading from "./workspace-page-heading.svelte";

  let {
    projectSlugId,
    view,
  }: {
    projectSlugId: string;
    view: string | undefined;
  } = $props();
  const session = getProjectManagementSession();
  const composing = $derived(view === "new" && !page.params.updateSlugId);
  const projectList = getProjectManagementList();
  const cache = useQueryClient();
  const bookmark = $derived(
    liveEmailUpdateBookmark({
      projectSlugId,
      searchParams: page.url.searchParams,
      view: composing ? "new" : undefined,
    }),
  );
  const query = createQuery(() =>
    projectEmailWorkspaceOptions({
      session,
      scope: bookmark?.scope ?? { projectSlugId },
      locale: getDisplayLocale(),
      enabled: bookmark !== undefined,
      suggestedConversationSlugId: bookmark?.suggestedConversationSlugId,
    }),
  );
  const unavailable = $derived(
    !bookmark
      ? "invalid_scope"
      : query.data?.success === false
        ? query.data.reason
        : hasHttpStatus(query.error, 403) ||
            hasHttpStatus(query.error, 404) ||
            hasHttpStatus(query.error, 400)
          ? "context_not_found"
          : undefined,
  );
  const showRetry = $derived(showReadRetry(query) && !unavailable);
  const workspace = $derived(
    query.data?.success &&
      (!query.isError || isTransientReadFailure(query.error))
      ? query.data
      : undefined,
  );
  const scope = $derived<ProjectEmailUpdateScope>(
    bookmark?.scope ?? { projectSlugId },
  );
  const fixedConversation = $derived(
    workspace?.conversations.find(
      ({ conversationSlugId }) =>
        conversationSlugId === scope.conversationSlugId,
    ),
  );
  const sentHref = $derived(emailUpdateHref(scope));
  function refreshHistory() {
    return cache.refetchQueries(
      {
        type: "active",
        queryKey: [
          projectEmailUpdateKey,
          session.userId,
          projectSlugId,
          scope.conversationSlugId,
        ],
        predicate: ({ queryKey: [, , , , , operation] }) =>
          operation === "workspace" ||
          operation === "history-list" ||
          operation === "history-detail" ||
          operation === "history-preview",
      },
      { cancelRefetch: false },
    );
  }
  const composeHref = $derived(
    emailUpdateHref({
      ...scope,
      conversationSlugId:
        scope.conversationSlugId ?? bookmark?.suggestedConversationSlugId,
      view: "new",
      suggested: bookmark?.suggestedConversationSlugId !== undefined,
    }),
  );
  const title = $derived(
    composing ? m.email_update_create() : m.email_update_sent(),
  );
  let redirectedVisit: string | undefined;
  let failedDestination = $state<string>();
  afterNavigate(({ to }) => {
    if (to?.url.href !== redirectedVisit) redirectedVisit = undefined;
  });
  function recoverBookmark(
    reason:
      | "context_not_found"
      | "conversation_not_found"
      | "update_not_found"
      | "invalid_scope",
  ) {
    const visit = page.url.href;
    if (visit === redirectedVisit) return;
    redirectedVisit = visit;
    showStatusToast({
      id: "email-update-bookmark",
      message:
        reason === "conversation_not_found" || reason === "invalid_scope"
          ? m.email_update_workspace_scope_missing()
          : reason === "update_not_found"
            ? m.email_update_workspace_missing()
            : m.project_create_not_found(),
    });
    const confirmedProject = projectList.projects?.some(
      (project) => project.projectSlugId === projectSlugId,
    );
    const fallback =
      reason === "update_not_found"
        ? sentHref
        : reason === "conversation_not_found" ||
            (reason === "invalid_scope" && confirmedProject)
          ? managementProjectSlugHref(projectSlugId)
          : manageHref();
    if (reason !== "invalid_scope" && session.userId) {
      clearUnavailableEmailUpdates({
        cache,
        userId: session.userId,
        recheckActive: false,
        unavailable: (project, conversation, operation) =>
          project === projectSlugId &&
          (reason !== "update_not_found" || operation !== "workspace") &&
          (reason === "context_not_found" ||
            conversation === scope.conversationSlugId),
      });
    }
    void replaceBookmark(fallback);
  }
  async function replaceBookmark(href: string) {
    failedDestination = undefined;
    try {
      await goto(href, { replace: true });
    } catch {
      failedDestination = href;
    }
  }
  function openTab({ event, href }: { event: MouseEvent; href: string }) {
    if (!isSameTabClick(event)) return;
    if (new URL(href, location.origin).href === location.href) {
      event.preventDefault();
      return;
    }
    if (isPreviousEmailUpdatePage(href)) {
      event.preventDefault();
      history.back();
    }
  }
</script>

<svelte:head><title>{title} · Agora</title></svelte:head>

<section
  class="
    mx-auto grid w-full max-w-[1008px] min-w-0 gap-6 px-[clamp(16px,3vw,24px)]
    pt-6 pb-12
  "
>
  <header class="grid min-w-0 gap-1 border-b border-sky-lighter pb-4">
    <WorkspacePageHeading
      {title}
      parentTitle={fixedConversation?.title}
      onrefresh={!composing && workspace ? refreshHistory : undefined}
    />
    {#if fixedConversation && !unavailable}
      <p class="text-sm font-semibold wrap-anywhere text-ink-light">
        <bdi>{fixedConversation.title}</bdi>
      </p>
    {/if}
  </header>
  {#if failedDestination}
    <p role="alert">{m.authoring_action_failed()}</p>
    <Button
      href={failedDestination}
      class="justify-self-start"
      variant="neutral">{m.project_create_retry()}</Button
    >
  {/if}
  {#if showRetry}
    <div role="status" class="grid justify-items-start gap-2">
      <p>{m.email_update_live_workspace_error()}</p>
      <Button
        variant="neutral"
        loading={query.isFetching}
        onclick={() => void query.refetch()}
      >
        {m.project_create_retry()}
      </Button>
    </div>
  {/if}
  {#if unavailable && session.userId}
    {@const reason = unavailable}
    <p
      class="sr-only"
      role="status"
      {@attach () => {
        untrack(() => {
          recoverBookmark(reason);
        });
      }}
    >
      {m.email_update_section()}
    </p>
  {:else if workspace && session.userId}
    {#if view === undefined || composing}
      <nav aria-label={m.email_update_section()} class="flex flex-wrap gap-2">
        <Button
          href={sentHref}
          aria-current={view === undefined ? "page" : undefined}
          variant={view === undefined ? "tinted-outline" : "quiet"}
          onclick={(event: MouseEvent) => {
            openTab({ event, href: sentHref });
          }}>{m.email_update_sent()}</Button
        >
        <Button
          href={composeHref}
          aria-current={view === "new" ? "page" : undefined}
          variant={view === "new" ? "tinted-outline" : "quiet"}
          onclick={(event: MouseEvent) => {
            openTab({ event, href: composeHref });
          }}>{m.email_update_create()}</Button
        >
      </nav>
    {/if}
    {#key JSON.stringify( [session.userId, scope, bookmark?.suggestedConversationSlugId, view] )}
      {#if composing}
        <LiveEmailUpdateComposer
          {scope}
          {workspace}
          initialConversationSlugId={bookmark?.suggestedConversationSlugId}
        />
      {:else}
        <LiveEmailUpdateHistory
          {scope}
          updateSlugId={view}
          onmissing={recoverBookmark}
        />
      {/if}
    {/key}
  {:else if !showRetry && !unavailable}
    <div
      role="progressbar"
      aria-label={m.email_update_section()}
      class="grid gap-4"
    >
      <Skeleton class="h-10 w-64 max-w-full" />
      <Skeleton class="h-6 w-2/3" />
      <Skeleton class="w-1/3" />
    </div>
  {/if}
</section>
