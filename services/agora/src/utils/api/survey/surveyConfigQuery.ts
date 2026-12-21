import type { QueryClient } from "@tanstack/vue-query";
import type {
  ProjectSurveyAuthoringResponse,
  SurveyFormSnapshot,
} from "src/shared/types/dto";

function projectRevisionKey(projectId: number) {
  return ["project-survey-revision", projectId];
}

export function predatesProjectSurveyEdit({
  queryClient,
  project,
}: {
  queryClient: QueryClient;
  project: SurveyFormSnapshot["projectSurvey"];
}): boolean {
  if (!project) return false;
  const saved = queryClient.getQueryData<number>(
    projectRevisionKey(project.projectId)
  );
  return saved !== undefined && project.revision < saved;
}

export async function refreshProjectSurveyForms({
  queryClient,
  saved,
}: {
  queryClient: QueryClient;
  saved: Pick<ProjectSurveyAuthoringResponse, "projectId" | "revision">;
}): Promise<void> {
  queryClient.setQueryData<number>(
    projectRevisionKey(saved.projectId),
    (revision) => Math.max(revision ?? 0, saved.revision)
  );
  const forms = queryClient.getQueriesData<SurveyFormSnapshot>({
    queryKey: ["survey-form"],
  });
  await Promise.all(
    forms.map(async ([queryKey, form]) => {
      if (
        form?.projectSurvey?.projectId === saved.projectId &&
        form.projectSurvey.revision < saved.revision
      ) {
        await queryClient.resetQueries({ queryKey, exact: true });
      }
    })
  );
}

export async function refreshSurveyConfigQueries({
  queryClient,
  conversationSlugId,
}: {
  queryClient: QueryClient;
  conversationSlugId: string;
}): Promise<void> {
  const allSurveyResults = ["survey-results-aggregated", conversationSlugId];
  const participationQueries = [
    "conversation",
    "participation-status",
    "survey-form",
    "survey-status",
  ].map((resource) => [resource, conversationSlugId]);

  await Promise.all([
    queryClient.resetQueries({ queryKey: allSurveyResults }),
    ...participationQueries.map(async (queryKey) => {
      await queryClient.cancelQueries({ queryKey });
      await queryClient.invalidateQueries({ queryKey });
    }),
  ]);
}
