<script lang="ts">
  import type { Snippet } from "svelte";

  import * as m from "#lib/paraglide/messages.js";
  import AnimatedAmount from "$ui/shared/animated-amount.svelte";
  import Button from "$ui/shared/button.svelte";
  import Icon from "$ui/shared/icon.svelte";
  import type { CollectionTextSnippet } from "$ui/shared/view-types.js";

  import { projectCardSize } from "./directory-grid.js";
  import ProjectBanner from "./project-banner.svelte";
  import ProjectUnlistedLabel from "./project-unlisted-label.svelte";
  import type { ProjectView } from "./view-types.js";

  let {
    project,
    href,
    organization,
    details,
    reading,
    compact = false,
  }: {
    project: ProjectView;
    href: string | undefined;
    organization?: Snippet;
    details?: Snippet;
    reading?: Snippet<[CollectionTextSnippet]>;
    compact?: boolean;
  } = $props();
  const size = $derived(projectCardSize(compact));
</script>

<article
  class={[
    `
      relative flex min-w-0 flex-col rounded-xl border border-sky-lighter
      bg-sky-white p-2 shadow-(--shadow-surface-subtle)
      hover:shadow-[0_2px_5px_#0000000d]
    `,
    size.card,
  ]}
>
  <ProjectBanner
    card
    class={`
      shrink-0 rounded-md
      ${size.cover}
    `}
    gradient={project.bannerGradient}
    src={project.coverImageSrc}
  />
  <div class="flex min-w-0 flex-1 flex-col gap-2 px-3 py-4">
    {#if organization !== undefined || project.organization.trim()}<div
        class="
          flex min-h-11 flex-wrap items-center gap-2 text-sm/none-base
          wrap-anywhere text-ink-light
        "
      >
        {#if organization}{@render organization()}{:else}<bdi
            >{project.organization}</bdi
          >{/if}
      </div>{/if}
    {#snippet text(title: string, description?: string)}
      <div class="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
        <h2
          class="m-0 max-w-full min-w-0 text-lg/6 font-semibold wrap-anywhere"
        >
          {#if href}<Button
              variant="unstyled"
              class="
                block cursor-pointer bg-transparent p-0 text-start text-ink-dark
                no-underline
                after:absolute after:inset-0 after:rounded-xl
                hover:text-primary-dark hover:underline
                hover:after:ring-1 hover:after:ring-primary-light
                focus-visible:text-primary-dark focus-visible:underline
                focus-visible:after:outline-3
                focus-visible:after:outline-offset-2
                focus-visible:after:outline-primary-light
              "
              {href}><bdi class="line-clamp-2">{title}</bdi></Button
            >{:else}<bdi class="line-clamp-2">{title}</bdi>{/if}
        </h2>
        {#if project.directoryVisibility === "unlisted"}<ProjectUnlistedLabel
          />{/if}
      </div>
      {#if description}<p
          dir="auto"
          class="
            mt-1 mb-2 line-clamp-2 text-sm/5.25 wrap-anywhere
            whitespace-pre-wrap text-ink-light
          "
        >
          {description}
        </p>{/if}
    {/snippet}
    {#if reading}{@render reading(text)}{:else}{@render text(
        project.title,
        project.description,
      )}{/if}
    <footer
      class="
        mt-auto flex min-h-[47px] flex-wrap items-center gap-3 border-t
        border-sky-lighter pt-4 text-sm text-ink-light
      "
    >
      {#if details}
        {@render details()}
      {:else}
        <span class="inline-flex items-center gap-1.25">
          <Icon name="list" size={14} />
          <AnimatedAmount
            amount={project.conversationCount}
            scope={project.id}
          />
          <span class={{ "sr-only": project.participantCount !== undefined }}
            >{m.project_create_conversations()}</span
          >
        </span>
        {#if project.participantCount !== undefined}<span
            class="inline-flex items-center gap-1.25"
          >
            <Icon name="people" size={14} />
            <AnimatedAmount
              amount={project.participantCount}
              scope={project.id}
            />
            <span class="sr-only">{m.authoring_participants()}</span>
          </span>{/if}
      {/if}
    </footer>
  </div>
</article>
