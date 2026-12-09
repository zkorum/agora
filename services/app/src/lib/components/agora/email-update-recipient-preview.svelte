<script lang="ts">
  import { participantProject } from "#lib/api/agora/participant-project.js";
  import * as m from "#lib/paraglide/messages.js";
  import type { EmailUpdateActivitySnapshot } from "$logic/agora/email-update.js";
  import {
    participantConversationHref,
    participantProjectHref,
  } from "$logic/agora/participant-paths.js";
  import type { WorkspaceProject } from "$logic/agora/project-creation.js";
  import Button from "$ui/shared/button.svelte";

  import { projectAttributionSections } from "../../../../../shared/src/branding/projectAttributionTranslations.js";
  import { participantProjectContent } from "./participant-project-presentation.js";
  import { projectAttributionRoleLabels } from "./project-presentation.js";

  let {
    project,
    activities,
    subject,
    body,
  }: {
    project: WorkspaceProject;
    activities: readonly EmailUpdateActivitySnapshot[];
    subject: string;
    body: string;
  } = $props();

  const publicProject = $derived(participantProject(project));
  const title = $derived(participantProjectContent(publicProject).title);
  const roles = $derived(projectAttributionRoleLabels());
  const creditGroups = $derived(
    projectAttributionSections
      .map(({ role }) => ({
        role,
        credits: publicProject.credits.filter((credit) => credit.role === role),
      }))
      .filter(({ credits }) => credits.length > 0),
  );
  const linkClass =
    "inline-flex min-h-11 items-center gap-2 text-start font-semibold text-primary-base underline underline-offset-2";
</script>

<article
  aria-label={m.email_update_compose_preview()}
  class="
    min-w-0 overflow-hidden rounded-xl border border-sky-lighter bg-sky-white
  "
>
  <div class="grid gap-1 border-b border-sky-lighter px-5 py-4">
    <span class="text-sm text-ink-light">{m.email_update_compose_from()}</span>
    <p dir="auto" class="font-semibold wrap-anywhere">{title}</p>
    {#if project.contact?.email}
      <p class="text-sm wrap-anywhere text-ink-light">
        {m.email_update_compose_reply_to()} <bdi>{project.contact.email}</bdi>
      </p>
    {/if}
  </div>
  {#if publicProject.headerBackgroundImageSrc}
    <img
      src={publicProject.headerBackgroundImageSrc}
      alt=""
      referrerpolicy="no-referrer"
      class="h-24 w-full object-cover"
    />
  {/if}
  <div
    class="
      grid gap-5 p-5
      md:p-8
    "
  >
    <h3 dir="auto" class="text-title-sm font-semibold wrap-anywhere">
      {subject}
    </h3>
    <p
      dir="auto"
      class="min-h-16 leading-relaxed wrap-anywhere whitespace-pre-wrap"
    >
      {body}
    </p>
    <footer class="grid gap-4 border-t border-sky-lighter pt-3">
      <div>
        <Button
          variant="unstyled"
          class={linkClass}
          href={participantProjectHref(project.projectSlug)}
        >
          <span class="icon-[lucide--folder] size-4 shrink-0" aria-hidden="true"
          ></span>
          <bdi class="wrap-anywhere">{title}</bdi>
        </Button>
        {#if activities.length}
          <ul class="grid">
            {#each activities as activity (activity.id)}
              <li>
                <Button
                  variant="unstyled"
                  class={linkClass}
                  href={participantConversationHref({
                    projectSlug: project.projectSlug,
                    conversationId: activity.id,
                  })}
                >
                  <span
                    class="icon-[lucide--link] size-4 shrink-0"
                    aria-hidden="true"
                  ></span>
                  <bdi class="wrap-anywhere">{activity.title}</bdi>
                </Button>
              </li>
            {/each}
          </ul>
        {/if}
      </div>
      {#if creditGroups.length}
        <div class="grid gap-2 text-sm text-ink-light">
          <p class="font-semibold">{m.project_create_credits()}</p>
          <dl class="grid gap-2">
            {#each creditGroups as { role, credits } (role)}
              <div>
                <dt class="font-medium">{roles[role]}</dt>
                {#each credits as credit (credit)}
                  <dd dir="auto" class="wrap-anywhere">{credit.name}</dd>
                {/each}
              </div>
            {/each}
          </dl>
        </div>
      {/if}
    </footer>
  </div>
</article>
