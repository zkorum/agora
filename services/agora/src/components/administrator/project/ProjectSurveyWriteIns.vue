<template>
  <ZKCard padding="1rem">
    <q-expansion-item v-model="open" :label="t('title')" :caption="t('help')">
      <div class="project-survey">
        <template v-if="denied || (!current && isError)">
          <p role="alert">{{ t("loadError") }}</p>
          <q-btn
            flat
            no-caps
            :label="t('retry')"
            :loading="isFetching"
            @click="reload"
          />
        </template>
        <q-spinner v-else-if="!current" color="primary" />
        <p v-else-if="!survey">{{ t("noSurveyTitle") }}</p>
        <template v-else>
          <section
            v-for="(question, index) in survey.questions"
            :key="question.id"
          >
            <strong>{{ question.prompt }}</strong>
            <div
              v-for="(option, position) in question.options"
              :key="option.id"
              class="project-survey__option"
            >
              <span>{{ option.label }}</span>
              <SurveyWriteInToggle
                :model-value="option.allowsText"
                :option-label="option.label"
                :previously-enabled="
                  current.survey?.questions[index].options[position]
                    .allowsText === true
                "
                :disabled="locked"
                @update:model-value="
                  (enabled) =>
                    toggle({ index, position, enabled: enabled === true })
                "
              />
            </div>
            <SurveyChoicePreview :question="question" />
          </section>
          <p v-if="status === 'saved'" role="status">{{ t("saved") }}</p>
          <p v-else-if="status === 'failed' && !conflict" role="alert">
            {{ t("saveError") }}
          </p>
          <template v-if="status === 'unconfirmed'">
            <p role="alert">{{ t("unconfirmed") }}</p>
            <q-btn
              no-caps
              :label="t('check')"
              :loading="isFetching"
              @click="reload"
            />
          </template>
          <template v-else-if="conflict">
            <p role="alert">{{ t("conflict") }}</p>
            <q-btn no-caps :label="t('useSaved')" @click="reset" />
          </template>
          <q-btn
            v-else
            color="primary"
            no-caps
            :label="t('save')"
            :loading="saving"
            :disable="!draft || locked"
            @click="save"
          />
        </template>
      </div>
    </q-expansion-item>
  </ZKCard>
</template>

<script setup lang="ts">
import { useQuery, useQueryClient } from "@tanstack/vue-query";
import { isAxiosError } from "axios";
import SurveyChoicePreview from "src/components/survey/SurveyChoicePreview.vue";
import SurveyWriteInToggle from "src/components/survey/SurveyWriteInToggle.vue";
import ZKCard from "src/components/ui-library/ZKCard.vue";
import { useComponentI18n } from "src/composables/ui/useComponentI18n";
import {
  type ProjectSurvey,
  projectSurveySchema,
  sameSurvey,
} from "src/shared/projectSurvey";
import type { ProjectSurveyAuthoringResponse } from "src/shared/types/dto";
import { useBackendSurveyApi } from "src/utils/api/survey/survey";
import { refreshProjectSurveyForms } from "src/utils/api/survey/surveyConfigQuery";
import { useViewerQueryScope } from "src/utils/query/viewerScope";
import { computed, onScopeDispose, ref, watch } from "vue";

import { projectSurveyWriteInsTranslations } from "./ProjectSurveyWriteIns.i18n";

const { projectSlug } = defineProps<{ projectSlug: string }>();
const { t } = useComponentI18n(projectSurveyWriteInsTranslations);
const { fetchProjectSurvey, saveProjectSurvey } = useBackendSurveyApi();
const client = useQueryClient();
const viewer = useViewerQueryScope();
const key = ["project-survey", projectSlug, viewer.value];
const controller = new AbortController();
onScopeDispose(() => controller.abort());
const open = ref(false);
const draft = ref<{
  original: ProjectSurveyAuthoringResponse;
  survey: ProjectSurvey;
}>();
const saving = ref(false);
const status = ref<"editing" | "failed" | "unconfirmed" | "saved">("editing");
const denied = ref(false);
const { data, isError, isFetching, refetch } = useQuery({
  queryKey: key,
  enabled: computed(() => open.value && !draft.value),
  queryFn: async ({ signal }) => {
    try {
      const result = await fetchProjectSurvey({ projectSlug, signal });
      denied.value = false;
      return result;
    } catch (error) {
      if (isAccessDenied(error)) denied.value = true;
      throw error;
    }
  },
  retry: false,
  networkMode: "always",
  staleTime: 30_000,
  gcTime: 0,
});

watch(data, (saved) => {
  if (saved) void refreshProjectSurveyForms({ queryClient: client, saved });
});

function isAccessDenied(error: unknown) {
  return (
    isAxiosError(error) && [401, 403, 404].includes(error.response?.status ?? 0)
  );
}
const current = computed(() => draft.value?.original ?? data.value);
const survey = computed(() => draft.value?.survey ?? data.value?.survey);
const conflict = computed(
  () =>
    draft.value !== undefined &&
    data.value !== undefined &&
    (data.value.revision !== draft.value.original.revision ||
      data.value.projectId !== draft.value.original.projectId)
);
const locked = computed(
  () =>
    saving.value ||
    isFetching.value ||
    status.value === "unconfirmed" ||
    conflict.value
);

function reset() {
  draft.value = undefined;
  status.value = "editing";
}

function toggle({
  index,
  position,
  enabled,
}: {
  index: number;
  position: number;
  enabled: boolean;
}) {
  const original = current.value;
  if (locked.value || !original?.survey) return;
  const edited =
    draft.value?.survey ?? projectSurveySchema.parse(original.survey);
  const option = edited.questions[index].options[position];
  const saved = original.survey.questions[index].options[position];
  if (!enabled && saved.allowsText === undefined) delete option.allowsText;
  else option.allowsText = enabled;
  status.value = "editing";
  draft.value = sameSurvey({ previous: original.survey, survey: edited })
    ? undefined
    : { original, survey: edited };
}

function confirm(saved: ProjectSurveyAuthoringResponse) {
  client.setQueryData(key, saved);
  draft.value = undefined;
  status.value = "saved";
}

async function reload() {
  const result = await refetch();
  if (controller.signal.aborted || !result.isSuccess || !draft.value) return;
  const { original, survey } = draft.value;
  if (
    result.data.projectId === original.projectId &&
    result.data.revision === original.revision + 1 &&
    sameSurvey({
      previous: result.data.survey,
      survey: projectSurveySchema.parse(survey),
    })
  ) {
    confirm(result.data);
  } else status.value = "failed";
}

async function save() {
  if (locked.value || !draft.value) return;
  const { original, survey } = draft.value;
  saving.value = true;
  try {
    const result = await saveProjectSurvey({
      request: {
        projectSlug,
        projectId: original.projectId,
        expectedRevision: original.revision,
        survey,
      },
      signal: controller.signal,
    });
    if (!controller.signal.aborted) confirm(result);
  } catch (error) {
    if (controller.signal.aborted) return;
    if (isAccessDenied(error)) {
      denied.value = true;
      return;
    }
    status.value = "unconfirmed";
    await reload();
  } finally {
    saving.value = false;
  }
}
</script>

<style scoped lang="scss">
.project-survey,
.project-survey section,
.project-survey__option {
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: 0.75rem;
  overflow-wrap: anywhere;
}
.project-survey {
  padding: 1rem;
  gap: 1.5rem;
}
.project-survey section {
  width: 100%;
  align-items: stretch;
}
.project-survey__option {
  margin-inline-start: 1rem;
  gap: 0.35rem;
}
</style>
