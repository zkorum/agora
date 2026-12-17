<script lang="ts">
  import { createQuery } from "@tanstack/svelte-query";

  import { conversationPageQueryOptions } from "#lib/api/conversation-page-query.js";
  import { showReadRetry } from "#lib/api/safe-read-retry.js";
  import * as m from "#lib/paraglide/messages.js";
  import type { Locale } from "#lib/paraglide/runtime.js";
  import Button from "$ui/shared/button.svelte";
  import type { CollectionTextSnippet } from "$ui/shared/view-types.js";

  import CollectionReading from "./collection-reading.svelte";

  let {
    conversationSlugId,
    client,
    visible,
    userId,
    locale,
    title,
    readScope,
    renderText,
  }: {
    conversationSlugId: string;
    visible: boolean;
    client: NonNullable<
      Parameters<typeof conversationPageQueryOptions>[0]["client"]
    >;
    userId: string | undefined;
    locale: Locale;
    title: string;
    readScope: string;
    renderText: CollectionTextSnippet;
  } = $props();
  const query = createQuery(() => ({
    ...conversationPageQueryOptions({
      client,
      conversationSlugId,
      locale,
      userId,
    }),
    staleTime: 0,
    enabled: visible,
  }));
  const refresh = () => query.refetch({ cancelRefetch: false });
  const conversation = $derived(
    query.isFetchedAfterMount &&
      query.isSuccess &&
      query.data.kind === "available"
      ? query.data.conversation
      : undefined,
  );
</script>

<CollectionReading
  text={{
    title:
      query.data?.kind === "unavailable"
        ? m.participant_conversation_not_found()
        : (conversation?.displayContent.content.title ?? title),
    bodyHtml: conversation?.displayContent.content.body,
  }}
  translation={conversation?.translation}
  subject={{ kind: "conversation", conversationSlugId }}
  sourceLanguageLabel={conversation?.displayContent.translationControl
    ?.sourceLanguageLabel}
  {readScope}
  {locale}
  {refresh}
  {renderText}
/>
{#if showReadRetry(query)}
  <Button
    class="relative z-1"
    variant="quiet"
    loading={query.isFetching}
    onclick={refresh}>{m.auth_retry()}</Button
  >
{/if}
