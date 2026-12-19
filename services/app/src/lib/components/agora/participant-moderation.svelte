<script lang="ts">
  import { createQuery } from "@tanstack/svelte-query";

  import { participantRestrictionsOptions } from "#lib/api/participant-moderation.js";
  import { isTransientReadFailure } from "#lib/api/safe-read-retry.js";
  import * as m from "#lib/paraglide/messages.js";
  import { getDisplayLocale } from "$components/shared/display-language-navigation.js";
  import Button from "$ui/shared/button.svelte";

  import ActivityReadFeedback from "./activity-read-feedback.svelte";
  import type { ModerationFeed } from "./moderation-feed.svelte.js";
  import { moderationReasons } from "./opinion-moderation.js";
  import {
    type LiftTarget,
    type ModerationMethod,
    restrictionLabel,
    scopeLabels,
  } from "./participant-moderation.js";
  import ParticipantModerationDialog from "./participant-moderation-dialog.svelte";
  import { getProjectManagementSession } from "./project-management-session.js";

  let {
    feed,
    conversationSlugId,
    method,
  }: {
    feed: ModerationFeed;
    conversationSlugId: string;
    method: ModerationMethod;
  } = $props();
  const session = getProjectManagementSession();
  let expanded = $state(false);
  let lift = $state.raw<LiftTarget>();
  const target = $derived(feed.participant ?? lift);
  const list = createQuery(() =>
    participantRestrictionsOptions({
      client: expanded ? session.client : undefined,
      getUserId: () => session.userId,
      conversationSlugId,
      onError: feed.reportError,
    }),
  );
  const restrictions = $derived(
    !list.isError || isTransientReadFailure(list.error)
      ? list.data?.restrictions
      : undefined,
  );
  const formatter = $derived(
    new Intl.DateTimeFormat(getDisplayLocale(), {
      dateStyle: "medium",
      timeStyle: "short",
    }),
  );
  function close() {
    lift = undefined;
    feed.closeParticipantModeration();
  }
</script>

<section class="grid min-w-0 gap-3">
  <Button
    bind:ref={feed.restrictionsToggle}
    variant="neutral"
    size="control"
    class="max-w-full justify-self-start wrap-anywhere whitespace-normal"
    aria-expanded={expanded}
    onclick={() => {
      expanded = !expanded;
    }}
  >
    <span
      aria-hidden="true"
      class="icon-[lucide--user-round-x] size-4 shrink-0 text-sky-dark"
    ></span>
    {m.participant_moderation_restricted()}
    <span
      aria-hidden="true"
      class={[
        "icon-[lucide--chevron-down] size-4 shrink-0",
        expanded && "rotate-180",
      ]}
    ></span>
  </Button>
  {#if expanded}
    <ActivityReadFeedback query={list} message={m.refresh_failed()} />
    {#if restrictions}
      {#each restrictions as row (row.restrictionSlugId)}
        <article
          class="
            flex min-w-0 flex-wrap items-center justify-between gap-3 rounded-xl
            border border-sky-lighter p-4
          "
        >
          <div class="grid min-w-0 gap-1 text-sm wrap-anywhere">
            <strong class="text-base"><bdi>{row.username}</bdi></strong>
            <p
              >{scopeLabels[row.scope]()} · {restrictionLabel({
                method,
                scope: row.scope,
                restriction: row.restriction,
              })}</p
            >
            <p>{m.opinion_feed_reason()}: {moderationReasons[row.reason]()}</p>
            {#if row.explanation}<p dir="auto" class="whitespace-pre-wrap"
                >{row.explanation}</p
              >{/if}
            <p class="text-ink-light">
              {#if row.moderator}{m.org_moderator()}: <bdi>{row.moderator}</bdi> ·
              {/if}
              <time datetime={row.createdAt}
                >{formatter.format(new Date(row.createdAt))}</time
              >
            </p>
          </div>
          {#if row.username !== session.username}
            <Button
              variant="neutral"
              size="control"
              class="max-w-full wrap-anywhere whitespace-normal"
              aria-haspopup="dialog"
              disabled={!list.isSuccess || list.isFetching}
              onclick={(event: MouseEvent & { currentTarget: HTMLElement }) => {
                lift = { restriction: row, opener: event.currentTarget };
              }}>{m.participant_moderation_lift()}</Button
            >
          {/if}
        </article>
      {:else}
        <p role="status">{m.participant_moderation_empty()}</p>
      {/each}
    {/if}
  {/if}
</section>

{#if target}
  {#key target}
    <ParticipantModerationDialog
      {target}
      {feed}
      {method}
      {conversationSlugId}
      {list}
      onclose={close}
    />
  {/key}
{/if}
