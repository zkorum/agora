<script lang="ts">
  import type { Snippet } from "svelte";

  import * as m from "#lib/paraglide/messages.js";
  import type { LinkedConversationSource } from "$logic/agora/linked-conversation.js";
  import Button from "$ui/shared/button.svelte";

  import ConversationBadge from "./conversation-badge.svelte";
  import LinkedConversationCredit from "./linked-conversation-credit.svelte";
  import type { LinkedConversationCreditView } from "./view-types.js";

  let {
    conversation,
    credit,
    actions,
    pendingSubmissions,
    duplicateFailed,
    next,
    href,
    dir,
  }: {
    conversation: Pick<
      LinkedConversationSource,
      "conversationType" | "prioritizationMethod" | "status" | "title"
    >;
    credit: LinkedConversationCreditView | undefined;
    actions?: Snippet;
    pendingSubmissions?: Snippet;
    duplicateFailed?: boolean;
    next?: Snippet;
    href: string | undefined;
    dir: "ltr" | "rtl";
  } = $props();
  const id = $props.id();
</script>

<article
  {dir}
  class="
    grid min-w-0 gap-2 rounded-xl border border-sky-lighter bg-sky-white p-4
    md:p-6
  "
>
  <div class="relative grid min-w-0 gap-2">
    <h3 dir="auto" class="row-start-2 min-w-0 font-bold wrap-anywhere">
      {#if href}
        <Button
          {href}
          variant="unstyled"
          aria-describedby={`${id}-kind ${id}-status`}
          class="
            block w-fit cursor-pointer text-start text-ink-darker
            after:absolute after:inset-0 after:rounded-md
            hover:underline
            focus-visible:after:outline-2 focus-visible:after:outline-offset-2
            focus-visible:after:outline-primary-base
          "
        >
          {conversation.title.trim() || m.project_workspace_activity_untitled()}
        </Button>
      {:else}
        {conversation.title.trim() || m.project_workspace_activity_untitled()}
      {/if}
    </h3>
    <div class="row-start-1 flex min-w-0 flex-wrap items-center gap-2">
      <span
        id={`${id}-kind`}
        class="
          inline-flex max-w-full
          [&>span]:whitespace-normal
        "
      >
        <ConversationBadge
          kind={conversation.conversationType}
          method={conversation.prioritizationMethod}
        />
      </span>
      <div class="ms-auto flex max-w-full items-center gap-2">
        <span
          id={`${id}-status`}
          class="
            inline-flex min-w-0
            [&>span]:whitespace-normal
          "
        >
          <ConversationBadge status={conversation.status} />
        </span>
        {#if actions}
          <div class="relative z-1 -my-2 flex shrink-0">{@render actions()}</div
          >
        {/if}
      </div>
    </div>
    {@render pendingSubmissions?.()}
  </div>
  {#if duplicateFailed}
    <p role="alert" class="text-sm text-red-darkest"
      >{m.project_workspace_activity_create_error()}</p
    >
  {/if}
  {#if credit}
    <div class="ms-3 grid min-w-0">
      <LinkedConversationCredit
        {credit}
        {dir}
        compact
        targetTitle={conversation.title}
      />
    </div>
  {/if}
  {@render next?.()}
</article>
