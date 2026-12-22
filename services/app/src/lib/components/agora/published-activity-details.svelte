<script lang="ts">
  import { onDestroy, untrack } from "svelte";

  import { getProjectBodyStatus } from "$logic/agora/project-rich-text.js";

  import { MAX_LENGTH_CONVERSATION_TITLE } from "../../../../../shared/src/shared.js";
  import ConversationDetailFields from "./conversation-detail-fields.svelte";
  import { getPublishedSettingsOpening } from "./published-preview-settings.svelte.js";

  interface Change {
    original: string;
    mine: string;
  }
  let {
    title,
    description,
    disabled,
    ontitle,
    ondescription,
  }: {
    title: string;
    description: string;
    disabled: boolean;
    ontitle: (change: Change) => void;
    ondescription: (change: Change) => void;
  } = $props();
  const opening = getPublishedSettingsOpening();
  // A refresh while Settings is open must not replace either the user's
  // wording or the version they saw when they started editing it.
  const initial = untrack(() => ({ title, description }));
  let name = $state(initial.title);
  let body = $state(initial.description);
  const status = $derived(getProjectBodyStatus(body));
  const dirty = $derived(
    name !== initial.title || body !== initial.description,
  );
  const valid = $derived(
    !!name.trim() &&
      name.trim().length <= MAX_LENGTH_CONVERSATION_TITLE &&
      !status.failure,
  );
  onDestroy(
    opening.register({
      dirty: () => dirty,
      busy: () => false,
      canKeep: () => !dirty || (!disabled && valid),
      keep() {
        if (disabled || !valid) return;
        if (name !== initial.title)
          ontitle({ original: initial.title, mine: name.trim() });
        if (body !== initial.description)
          ondescription({ original: initial.description, mine: status.html });
      },
    }),
  );
</script>

<div class="grid min-w-0 gap-3">
  <ConversationDetailFields
    bind:title={name}
    bind:descriptionHtml={body}
    {status}
    {disabled}
  />
</div>
