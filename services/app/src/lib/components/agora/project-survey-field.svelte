<script lang="ts">
  import * as m from "#lib/paraglide/messages.js";
  import { page } from "$app/state";
  import type { WorkspaceProject } from "$logic/agora/project-creation.js";
  import { getWorkspaceProjects } from "$state/agora/workspace-projects.svelte.js";

  import ProjectSurveyDialog from "./project-survey-dialog.svelte";
  import { surveyQuestionBookmark } from "./ranking-source-navigation.js";

  let {
    project,
    dir,
  }: {
    project: WorkspaceProject;
    dir: "ltr" | "rtl";
  } = $props();
  function focusSurveyHeading(heading: HTMLElement) {
    if (page.url.hash !== `#${heading.id}`) return;
    // Let navigation release the outgoing dialog's focus trap and reset the
    // workspace scroll container first. This also handles data loaded after hydration.
    const frame = requestAnimationFrame(() => {
      heading.focus({ preventScroll: true });
      heading.scrollIntoView({ block: "start" });
    });
    return () => {
      cancelAnimationFrame(frame);
    };
  }
  const { projects: workspace } = getWorkspaceProjects();
  type SurveyChange = Omit<
    Parameters<typeof workspace.saveProjectSurvey>[0],
    "projectSlug"
  >;

  const editor = $derived.by(() => {
    const { projectSlug, survey } = project;
    return {
      action: "edit" as const,
      scope: "project" as const,
      survey,
      save: async (change: SurveyChange) =>
        (await workspace.saveProjectSurvey({ projectSlug, ...change })) !==
        undefined,
    };
  });
</script>

<section class="grid min-w-0 gap-2" aria-labelledby="project-survey">
  <h3
    id="project-survey"
    tabindex="-1"
    class="font-semibold"
    {@attach focusSurveyHeading}>{m.project_survey_heading()}</h3
  >
  {#key `${project.projectId}:${page.url.search}`}
    <ProjectSurveyDialog
      initialQuestion={workspace.hasMockControls
        ? surveyQuestionBookmark(page.url)
        : undefined}
      {editor}
      {dir}
      disabled={workspace.isUpdatingProject}
    />
  {/key}
</section>
