import { QueryClient, VueQueryPlugin } from "@tanstack/vue-query";
import { QBtn, QCheckbox, QExpansionItem, QSpinner, Quasar } from "quasar";
import { projectSurveySchema } from "src/shared/projectSurvey";
import type { useBackendSurveyApi } from "src/utils/api/survey/survey";
import { getSurveyFormQueryKey } from "src/utils/query/conversationQueryKeys";
import { expect, it, vi } from "vitest";
import { createApp, nextTick } from "vue";
import { createI18n } from "vue-i18n";

import ProjectSurveyWriteIns from "./ProjectSurveyWriteIns.vue";

const api = vi.hoisted(() => ({
  fetchProjectSurvey:
    vi.fn<ReturnType<typeof useBackendSurveyApi>["fetchProjectSurvey"]>(),
  saveProjectSurvey:
    vi.fn<ReturnType<typeof useBackendSurveyApi>["saveProjectSurvey"]>(),
}));
vi.mock("src/utils/api/survey/survey", () => ({
  useBackendSurveyApi: () => api,
}));
vi.mock("src/utils/query/viewerScope", () => ({
  useViewerQueryScope: () => ({ value: viewerScope }),
}));
vi.mock("src/components/survey/SurveyChoicePreview.vue", () => ({
  default: () => null,
}));
vi.mock("src/components/ui-library/ZKInfoBanner.vue", () => ({
  default: () => null,
}));
const viewerScope = { kind: "viewer", userId: "owner" } as const;

it("discards outdated participant forms on conflict without replaying an uncertain save", async () => {
  const original = {
    projectId: 23,
    revision: 1,
    survey: projectSurveySchema.parse({
      questions: [
        {
          id: "00000000-0000-4000-8000-000000000001",
          prompt: "Transport?",
          required: true,
          multiple: false,
          options: [
            { id: "00000000-0000-4000-8000-000000000002", label: "Bicycle" },
            {
              id: "00000000-0000-4000-8000-000000000003",
              label: "Other",
              allowsText: true,
            },
          ],
        },
      ],
    }),
  };
  const updated = structuredClone(original);
  updated.revision = 2;
  updated.survey.questions[0].options[1].allowsText = false;
  api.fetchProjectSurvey
    .mockResolvedValueOnce(original)
    .mockRejectedValueOnce(new Error("Offline"))
    .mockResolvedValueOnce(updated);
  api.saveProjectSurvey.mockRejectedValueOnce(new Error("Lost response"));
  const queryClient = new QueryClient();
  const key = getSurveyFormQueryKey({
    conversationSlugId: "activity",
    viewerScope,
    displayLanguage: "en",
    spokenLanguages: [],
  });
  queryClient.setQueryData(key, {
    projectSurvey: { projectId: 23, revision: 1 },
  });
  const app = createApp(ProjectSurveyWriteIns, { projectSlug: "transit" });
  app.use(VueQueryPlugin, { queryClient });
  app.use(Quasar, {
    components: { QBtn, QCheckbox, QExpansionItem, QSpinner },
  });
  app.use(createI18n({ legacy: false, locale: "en" }));
  const root = document.createElement("div");
  app.mount(root);
  try {
    expect(api.fetchProjectSurvey).not.toHaveBeenCalled();
    root.querySelector<HTMLElement>("[aria-expanded]")?.click();
    await vi.waitFor(() => expect(root.textContent).toContain("Transport?"));
    expect(queryClient.getQueryData(key)).toBeDefined();
    root.querySelector<HTMLElement>('[role="checkbox"]')?.click();
    await nextTick();
    root.querySelector("button")?.click();
    await vi.waitFor(() => expect(root.textContent).toContain("Check again"));
    root.querySelector("button")?.click();
    await vi.waitFor(() =>
      expect(root.textContent).toContain("Use saved version")
    );
    expect(api.saveProjectSurvey).toHaveBeenCalledOnce();
    expect(api.fetchProjectSurvey).toHaveBeenCalledTimes(3);
    expect(queryClient.getQueryData(key)).toBeUndefined();
  } finally {
    app.unmount();
    queryClient.clear();
  }
});
