<script lang="ts">
  import * as m from "#lib/paraglide/messages.js";
  import { browser } from "$app/env";
  import { participantProjectHref } from "$logic/agora/participant-paths.js";
  import Field from "$ui/shared/field.svelte";

  import { MAX_LENGTH_NAME_CREATOR } from "../../../../../shared/src/shared.js";
  import { publicProjectSlugSchema } from "../../../../../shared/src/types/project-links.js";

  let { value = $bindable(), readonly }: { value: string; readonly: boolean } =
    $props();
  const previewId = $props.id();
  const valid = $derived(publicProjectSlugSchema.safeParse(value).success);
  const preview = $derived(
    browser && valid
      ? new URL(participantProjectHref(value), location.origin).href
      : undefined,
  );
</script>

<Field
  label={m.project_workspace_public_address()}
  bind:value
  {readonly}
  hint={m.project_workspace_public_address_hint()}
  inputProps={{
    dir: "ltr",
    maxlength: MAX_LENGTH_NAME_CREATOR,
    spellcheck: false,
    autocapitalize: "none",
    onkeydown: (event: KeyboardEvent) => {
      // Changing an address is separate from submitting Project settings.
      if (event.key === "Enter" && !event.isComposing) event.preventDefault();
    },
    "aria-invalid": !valid,
    "aria-describedby": preview ? previewId : undefined,
  }}
>
  {#snippet footerAction()}
    {#if preview}
      <bdi
        id={previewId}
        dir="ltr"
        class="w-full text-sm wrap-anywhere text-ink-base">{preview}</bdi
      >
    {/if}
  {/snippet}
</Field>
