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
  const queryKeys = [
    "conversation",
    "participation-status",
    "survey-form",
    "survey-status",
  ].map((resource) => [resource, conversationSlugId]);

  // Invalidation alone reuses a running first fetch. Cancel pre-edit prefetches
  // too, so their late responses cannot make obsolete questionnaire data fresh.
  await Promise.all(
    queryKeys.map((queryKey) => queryClient.cancelQueries({ queryKey }))
  );
  await Promise.all(
    queryKeys.map((queryKey) =>
      queryClient.invalidateQueries({ queryKey, refetchType: "active" })
    )
  );
}
