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
    confirmWebsite,
    onnavigate,
  }: {
    contact: NonNullable<
      PostApiV1ProjectParticipantPageFetchResponse["project"]["contact"]
    >;
    confirmWebsite: (href: string) => (event: MouseEvent) => void;
    onnavigate: (event: MouseEvent) => void;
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
  <section
    class="grid min-w-0 grid-cols-1 gap-3 border-t border-sky-lighter pt-4"
  >
    <h3 class="text-sm font-semibold wrap-anywhere text-ink-light">
      {m.project_create_contact_heading()}
    </h3>
    <div
      class="
        flex min-w-0 items-center gap-3
        @max-[12rem]:flex-col @max-[12rem]:items-start
      "
    >
      <ParticipantCreditMark credit={{ name, image: contact.imageUrl }} />
      <div class="min-w-0 wrap-anywhere">
        <p dir="auto" class="font-semibold">{name}</p>
        {#if subtitle}
          <p dir="auto" class="text-sm text-ink-light">{subtitle}</p>
        {/if}
      </div>
    </div>
    {#if contact.email !== undefined || website.success}
      <div class="flex min-w-0 flex-wrap gap-2">
        {#if contact.email}
          <Button
            variant="neutral"
            size="control"
            class="min-h-11 max-w-full min-w-0 grow"
            href={`mailto:${contact.email}`}
          >
            <Icon name="mail" size={16} />
            <span class="min-w-0 wrap-anywhere whitespace-normal">
              {m.project_create_contact_email()}
            </span>
          </Button>
        {/if}
        {#if website.success}
          {@const external = websiteLinkTarget(website.data)}
          <Button
            variant="neutral"
            size="control"
            class="min-h-11 max-w-full min-w-0 grow"
            {...external
              ? { onclick: confirmWebsite(website.data) }
              : { href: website.data, onclick: onnavigate }}
          >
            {#if external}
              <span
                class="icon-[lucide--external-link] size-4 shrink-0"
                aria-hidden="true"
              ></span>
            {:else}
              <Icon name="globe" size={16} />
            {/if}
            <span class="min-w-0 wrap-anywhere whitespace-normal">
              {m.project_create_contact_website()}
            </span>
          </Button>
        {/if}
      </div>
    {/if}
  </section>
{/if}
