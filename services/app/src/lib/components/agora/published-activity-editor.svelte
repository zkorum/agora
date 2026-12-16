<script lang="ts">
  import type { Snippet } from "svelte";

  import * as m from "#lib/paraglide/messages.js";
  import type { PublishedMethod } from "$logic/agora/published-activity-review.js";

  import { providePublishedPreviewSettings } from "./published-preview-settings.svelte.js";
  import PublishedResultContributors from "./published-result-contributors.svelte";
  import PublishedSettingsReview from "./published-settings-review.svelte";

  let {
    userId,
    conversationSlugId,
    method,
    settingsOpen,
    children,
  }: {
    userId: string;
    conversationSlugId: string;
    method: PublishedMethod;
    settingsOpen: boolean;
    children: Snippet;
  } = $props();
  const { plural } = providePublishedPreviewSettings();
</script>

<PublishedSettingsReview {conversationSlugId} {userId} {method} />
<PublishedResultContributors {conversationSlugId} {userId} {method} />
{#if plural.current && !settingsOpen}
  <p class="mx-auto w-full max-w-[1008px] text-sm text-ink-light" role="status">
    {m.plural_settings_preview()}
  </p>
{/if}
{@render children()}
