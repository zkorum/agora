<script lang="ts">
  import type { PostApiV1ProjectParticipantPageFetchResponse } from "#lib/api/generated/types.gen.js";
  import * as m from "#lib/paraglide/messages.js";
  import { projectHttpsUrlSchema } from "$logic/agora/project-fields.js";
  import Button from "$ui/shared/button.svelte";
  import Icon from "$ui/shared/icon.svelte";
  import { websiteLinkTarget } from "$ui/shared/link-target.js";

  import ParticipantCreditMark from "./participant-credit-mark.svelte";

  let {
    contact,
  }: {
    contact: NonNullable<
      PostApiV1ProjectParticipantPageFetchResponse["project"]["contact"]
    >;
  } = $props();

  // OpenAPI represents the excluded name fields on email-only contacts as unknown.
  const personName = $derived(
    [contact.firstName, contact.lastName]
      .filter((part) => typeof part === "string")
      .join(" "),
  );
  const affiliation = $derived(
    typeof contact.affiliationName === "string"
      ? contact.affiliationName
      : undefined,
  );
  const name = $derived(personName || (affiliation ?? contact.email));
  const subtitle = $derived(
    [contact.roleLabel, personName ? affiliation : undefined]
      .filter(Boolean)
      .join(" · "),
  );
  const website = $derived(projectHttpsUrlSchema.safeParse(contact.websiteUrl));
</script>

{#if name}
  <section class="grid min-w-0 grid-cols-1 gap-3">
    <h3 class="text-sm font-semibold text-ink-light">
      {m.project_create_contact_heading()}
    </h3>
    <div class="flex items-center gap-3">
      <ParticipantCreditMark credit={{ name, image: contact.imageUrl }} />
      <div class="min-w-0 wrap-anywhere">
        <p dir="auto" class="font-semibold">{name}</p>
        {#if subtitle}
          <p dir="auto" class="text-sm text-ink-light">{subtitle}</p>
        {/if}
      </div>
    </div>
    {#if contact.email}
      <Button variant="outline" size="control" href={`mailto:${contact.email}`}>
        <Icon name="mail" />
        <span class="wrap-anywhere whitespace-normal">
          {m.project_create_contact_email()}
        </span>
      </Button>
    {/if}
    {#if website.success}
      <Button
        variant="outline"
        size="control"
        href={website.data}
        target={websiteLinkTarget(website.data)}
        rel="noopener noreferrer"
      >
        <span
          class="icon-[lucide--external-link] size-4 shrink-0"
          aria-hidden="true"
        ></span>
        <span class="wrap-anywhere whitespace-normal">
          {m.project_create_contact_website()}
        </span>
      </Button>
    {/if}
  </section>
{/if}
