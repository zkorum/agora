<script lang="ts">
  import { createQuery } from "@tanstack/svelte-query";
  import { tick } from "svelte";

  import {
    conversationPageQueryOptions,
    createPublicConversationPageClient,
  } from "#lib/api/conversation-page-query.js";
  import * as m from "#lib/paraglide/messages.js";
  import {
    getLocale,
    getTextDirection,
    type Locale,
  } from "#lib/paraglide/runtime.js";
  import { browser } from "$app/env";
  import { page } from "$app/state";
  import {
    participantConversationHref,
    participantEmbedHref,
  } from "$logic/agora/participant-paths.js";
  import Button from "$ui/shared/button.svelte";
  import Dialog from "$ui/shared/dialog.svelte";
  import Field from "$ui/shared/field.svelte";
  import LanguageSelect from "$ui/shared/language-select.svelte";
  import { showSuccessToast } from "$ui/shared/toast.js";

  let {
    conversationSlugId,
    publicSlug,
    open = $bindable(false),
  }: {
    conversationSlugId: string;
    publicSlug?: string;
    open: boolean;
  } = $props();
  let locale = $state(getLocale());
  let height = $state("720");
  let preview = $state(false);
  let mobile = $state(false);
  let manual = $state<"code" | "link">();
  let codeLabel = $state.raw<HTMLElement | null>(null);
  let linkLabel = $state.raw<HTMLElement | null>(null);
  const valid = $derived(/^\d{3,4}$/.test(height) && Number(height) >= 320);
  const client = browser
    ? createPublicConversationPageClient(window.fetch.bind(window))
    : undefined;
  const activity = createQuery(() =>
    conversationPageQueryOptions({ client, conversationSlugId, locale }),
  );
  const title = $derived(
    activity.data?.kind === "available"
      ? activity.data.conversation.displayContent.content.title
      : `${m.brand_name()} · ${m.collection_activity()} ${conversationSlugId}`,
  );
  const url = $derived(
    new URL(
      participantEmbedHref({ conversationSlugId, locale }),
      page.url.origin,
    ).href,
  );
  const code = $derived.by(() => {
    if (!browser || !valid) return "";
    // Let the browser escape publisher-visible markup, including quotes in titles.
    const frame = document.createElement("iframe");
    frame.src = url;
    frame.title = title;
    frame.width = "100%";
    frame.height = height;
    frame.style.border = "0";
    frame.loading = "lazy";
    frame.referrerPolicy = "no-referrer";
    const link = document.createElement("a");
    link.href = new URL(
      participantConversationHref({
        conversationSlugId,
        locale,
        publicSlug:
          activity.data?.kind === "available"
            ? activity.data.conversation.publicProjectSlug
            : publicSlug,
      }),
      page.url.origin,
    ).href;
    link.textContent = title;
    return `${frame.outerHTML}\n${link.outerHTML}`;
  });

  async function togglePreview(
    event: MouseEvent & { currentTarget: HTMLButtonElement },
  ) {
    const trigger = event.currentTarget;
    preview = !preview;
    if (preview) {
      await tick();
      trigger.scrollIntoView({ block: "start" });
    }
  }

  async function copy(kind: "code" | "link") {
    try {
      await navigator.clipboard.writeText(kind === "code" ? code : url);
      manual = undefined;
      showSuccessToast({
        id: "clipboard-copy",
        message:
          kind === "code" ? m.embed_copied() : m.participant_share_copied(),
      });
    } catch {
      manual = kind;
      await tick();
      const label = kind === "code" ? codeLabel : linkLabel;
      const field =
        label instanceof HTMLLabelElement ? label.control : undefined;
      if (
        field instanceof HTMLInputElement ||
        field instanceof HTMLTextAreaElement
      ) {
        field.focus();
        field.select();
      }
    }
  }
</script>

<Dialog
  bind:open
  title={m.embed_activity()}
  closeLabel={m.workspace_dialog_close()}
  dir={getTextDirection()}
  footerInset="action"
>
  <div class="mt-3 grid grid-cols-1 gap-4 p-1">
    <div class="flex flex-wrap items-center justify-between gap-2">
      <span class="font-medium text-ink-base">{m.language_label()}</span>
      <LanguageSelect
        variant="header"
        value={locale}
        onchange={(value: Locale) => {
          locale = value;
        }}
      />
    </div>
    <Field
      label={m.embed_height()}
      bind:value={height}
      inputProps={{ inputmode: "numeric", maxlength: 4 }}
      error={valid ? undefined : m.embed_height_error()}
    />
    <Field
      label="HTML"
      multiline
      readonly
      value={code}
      bind:labelRef={codeLabel}
      hint={manual === "code" ? m.embed_manual() : undefined}
      textareaProps={{ dir: "ltr", rows: 7, class: "font-mono text-sm" }}
    />
    {#if manual === "link"}
      <Field
        label="URL"
        value={url}
        readonly
        bind:labelRef={linkLabel}
        hint={m.embed_manual()}
        inputProps={{ dir: "ltr" }}
      />
    {/if}
    <div class="@container flex flex-wrap items-center gap-2">
      <Button
        variant="quiet"
        size="control"
        class="
          group min-h-11 min-w-0 flex-1 scroll-mt-1 justify-start wrap-anywhere
          whitespace-normal
        "
        aria-expanded={preview}
        onclick={togglePreview}
      >
        <span
          class="
            icon-[lucide--chevron-down] size-4 shrink-0
            group-aria-expanded:rotate-180
          "
          aria-hidden="true"
        ></span>
        {m.activity_preview_title()}
      </Button>
      {#if preview}
        <Button
          size="control"
          variant={mobile ? "tinted-outline" : "neutral"}
          class="
            min-h-11 max-w-full wrap-anywhere whitespace-normal
            @max-[22.5rem]:hidden
          "
          aria-pressed={mobile}
          onclick={() => (mobile = !mobile)}
        >
          <span
            class="icon-[lucide--smartphone] size-4 shrink-0"
            aria-hidden="true"
          ></span>{m.embed_mobile()}
        </Button>
      {/if}
    </div>
    {#if preview}
      <iframe
        inert
        tabindex="-1"
        src={`${url}?preview=1`}
        referrerpolicy="no-referrer"
        {title}
        height={valid ? height : "720"}
        class={[
          "mx-auto block w-full rounded-lg border border-sky-light",
          mobile && "max-w-90",
        ]}
      ></iframe>
    {/if}
  </div>
  {#snippet footer()}
    <Button size="control" variant="neutral" onclick={() => copy("link")}>
      <span class="icon-[lucide--link] size-4 shrink-0" aria-hidden="true"
      ></span>
      {m.project_workspace_copy_link()}
    </Button>
    <Button
      size="control"
      variant="solid"
      disabled={!valid}
      onclick={() => copy("code")}
    >
      <span class="icon-[lucide--copy] size-4 shrink-0" aria-hidden="true"
      ></span>
      {m.embed_copy()}
    </Button>
  {/snippet}
</Dialog>
