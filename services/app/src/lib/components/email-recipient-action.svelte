<script lang="ts">
  import { onMount } from "svelte";

  import { createPublicConversationPageClient } from "#lib/api/conversation-page-query.js";
  import {
    postApiV1ConversationEmailUpdateActionManageOptOut as optOut,
    postApiV1ConversationEmailUpdateActionOutcome as outcome,
    postApiV1ConversationEmailUpdateActionReport as report,
    postApiV1ConversationEmailUpdateActionResolve as resolve,
    postApiV1ConversationEmailUpdateActionUnsubscribe as unsubscribe,
  } from "#lib/api/generated/sdk.gen.js";
  import type {
    PostApiV1ConversationEmailUpdateActionManageOptOutData as Manage,
    PostApiV1ConversationEmailUpdateActionReportData as Report,
    PostApiV1ConversationEmailUpdateActionResolveResponse as Resolution,
  } from "#lib/api/generated/types.gen.js";
  import { readUncachedOutcome } from "#lib/api/safe-read-retry.js";
  import { confirmWrite } from "#lib/api/write-recovery.js";
  import * as m from "#lib/paraglide/messages.js";
  import Button from "$ui/shared/button.svelte";

  let { action, token }: { action: string; token: string } = $props();
  const controller = new AbortController();
  const { signal } = controller;
  const client = createPublicConversationPageClient(fetch);
  let result = $state.raw<Resolution>();
  let failed = $state(false);
  let done = $state(false);
  let busy = $state(false);
  let followUp = $state<string>();
  let pending = $state<string>();
  let reason = $state<Report["body"]["reason"]>("spam");
  const reasons = $derived({
    spam: m.opinion_reason_spam(),
    abuse: m.email_abuse(),
    unrelated_content: m.email_unrelated(),
    other: m.opinion_reason_other(),
  });
  const expected = $derived(
    result?.success &&
      (result.action === "report"
        ? "report"
        : result.action === "manage_preferences"
          ? "preferences"
          : "unsubscribe"),
  );
  async function load() {
    failed = false;
    try {
      if (!client) throw new Error("Missing API origin");
      result = await readUncachedOutcome({
        signal,
        read: async () =>
          (
            await resolve({
              client,
              signal,
              throwOnError: true,
              body: { token },
            })
          ).data,
      });
    } catch {
      failed = true;
    }
  }
  onMount(() => {
    void load();
    return () => {
      controller.abort();
    };
  });
  async function submit(target?: Manage["body"]["target"]) {
    if (busy || !client) return;
    busy = true;
    failed = false;
    const reference = pending ?? crypto.randomUUID();
    const body = { reference, token: followUp ?? token };
    const options = { client, signal, throwOnError: true } as const;
    async function write() {
      if (action === "report" && !followUp) {
        const { data } = await report({
          ...options,
          body: { ...body, reason },
        });
        if (data.success) followUp = data.availableAction?.token;
        else result = data;
        return;
      }
      const { data } = target
        ? await optOut({ ...options, body: { ...body, target } })
        : await unsubscribe({ ...options, body });
      if (!data.success) {
        result = data;
        return;
      }
      followUp = undefined;
    }
    try {
      const confirmed = await confirmWrite({
        signal,
        write: pending ? undefined : write,
        onReadError: () => {
          failed = true;
        },
        read: async () => (await outcome({ ...options, body })).data.confirmed,
      });
      if (confirmed && pending) followUp = undefined;
      pending = confirmed ? undefined : reference;
      done = confirmed;
    } catch {
      failed = true;
    } finally {
      busy = false;
    }
  }
</script>

<div class="mx-auto grid max-w-xl gap-5 p-6">
  <h1 class="text-xl font-semibold">
    {action === "report" ? m.email_report() : m.settings_email_updates()}
  </h1>
  {#if pending}
    <p role="status">{m.settings_change_unconfirmed()}</p>
    <Button variant="neutral" disabled={busy} onclick={() => void submit()}
      >{m.auth_retry()}</Button
    >
  {:else if result && (!result.success || expected !== action)}
    <p>{m.email_link_unavailable()}</p>
  {:else if done}
    <p role="status">{m.email_done()}</p>
    {#if followUp}<Button
        variant="neutral"
        disabled={busy}
        onclick={() => void submit()}>{m.email_unsubscribe()}</Button
      >{/if}
  {:else if result?.success}
    {@const scope = result.scope}
    {#if scope.kind === "project"}<h2 dir="auto">{scope.title}</h2>{/if}
    {#if result.action === "report"}
      <p dir="auto">{result.subject}</p>
      {#each ["spam", "abuse", "unrelated_content", "other"] as const as option (option)}
        <Button
          variant={reason === option ? "solid" : "neutral"}
          aria-pressed={reason === option}
          disabled={busy}
          onclick={() => (reason = option)}>{reasons[option]}</Button
        >
      {/each}
      <Button variant="solid" disabled={busy} onclick={() => void submit()}
        >{m.email_report()}</Button
      >
    {:else if result.action === "manage_preferences"}
      {#if scope.kind === "project"}
        <Button
          variant="neutral"
          disabled={busy}
          onclick={() =>
            void submit({ kind: "project", projectSlug: scope.projectSlug })}
          >{m.email_unsubscribe_project()}</Button
        >
      {/if}
      {#if "conversations" in scope}
        {#each scope.conversations as item (item.conversationSlugId)}
          <Button
            variant="neutral"
            disabled={busy}
            onclick={() =>
              void submit({
                kind: "conversation",
                conversationSlugId: item.conversationSlugId,
              })}>{m.email_unsubscribe()}: {item.title}</Button
          >
        {/each}
      {/if}
    {:else}
      {#if scope.kind !== "project"}{#each scope.conversations as item (item.conversationSlugId)}<p
            dir="auto">{item.title}</p
          >{/each}{/if}
      <Button variant="solid" disabled={busy} onclick={() => void submit()}
        >{scope.kind === "project"
          ? m.email_unsubscribe_project()
          : m.email_unsubscribe()}</Button
      >
    {/if}
  {/if}
  {#if failed}<p role="alert">{m.settings_change_unconfirmed()}</p>
    {#if !result}<Button variant="neutral" onclick={() => void load()}
        >{m.auth_retry()}</Button
      >{/if}
  {/if}
</div>
