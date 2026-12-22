<template>
  <div class="column q-gutter-y-md" :aria-busy="busy">
    <h2 class="text-h6">{{ t("title") }}</h2>
    <template v-if="outcome?.kind === 'review'">
      <template v-if="deleting">
        <p>{{ t("warning") }}</p>
        <q-btn
          color="negative"
          :disable="busy"
          no-caps
          :label="t('confirm')"
          @click="check('delete')"
        />
        <q-btn
          flat
          :disable="busy"
          no-caps
          :label="t('back')"
          @click="deleting = false"
        />
      </template>
      <template v-else>
        <p>{{ t("explain") }}</p>
        <table v-if="outcome.counts.length">
          <thead>
            <tr>
              <th>{{ t("title") }}</th>
              <th>{{ t("transfer") }}</th>
              <th>{{ t("conflict") }}</th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="row in outcome.counts" :key="row.category">
              <th scope="row">{{ t(row.category) }}</th>
              <td class="text-center">{{ row.transfer }}</td>
              <td class="text-center">{{ row.conflict }}</td>
            </tr>
          </tbody>
        </table>
        <q-btn
          color="primary"
          :disable="busy"
          no-caps
          :label="t('merge')"
          @click="check('merge')"
        />
        <q-btn
          flat
          :disable="busy"
          no-caps
          :label="t('delete')"
          @click="deleting = true"
        />
      </template>
    </template>
    <template v-else>
      <p v-if="outcome?.kind === 'settling'" role="status">{{ t("wait") }}</p>
      <q-btn no-caps :loading="busy" :label="t('retry')" @click="check()" />
    </template>
    <p v-if="changed" role="alert">{{ t("changed") }}</p>
    <q-btn
      flat
      :disable="busy"
      no-caps
      :label="t('cancel')"
      @click="check('cancel')"
    />
  </div>
</template>

<script setup lang="ts">
import {
  type ApiV1AuthGuestDecidePostRequest,
  AuthApiAxiosParamCreator,
  AuthApiFactory,
} from "src/api";
import { useComponentI18n } from "src/composables/ui/useComponentI18n";
import { useVerificationComplete } from "src/composables/verification/useVerificationComplete";
import { guestSignInOutcome } from "src/shared/types/dto-auth";
import { api } from "src/utils/api/client";
import { useCommonApi } from "src/utils/api/common";
import { requestBackendAuthStatus } from "src/utils/auth/refreshAuthState";
import { useNotify } from "src/utils/ui/notify";
import { onMounted, onUnmounted, ref, shallowRef } from "vue";
import type { z } from "zod";

import { guestReviewTranslations } from "./GuestReview.i18n";

type Outcome = z.infer<typeof guestSignInOutcome>;
const props = defineProps<{ attemptId: string }>();
const emit = defineEmits<{
  cancel: [];
  signedIn: [result: Extract<Outcome, { kind: "merged" | "deleted" }>];
}>();
const { t } = useComponentI18n(guestReviewTranslations);
const { showNotifyMessage } = useNotify();
const { completeVerification } = useVerificationComplete();
let unmounted = false;
onUnmounted(() => {
  unmounted = true;
});
const { buildEncodedUcan, createRawAxiosRequestConfig } = useCommonApi();
const factory = AuthApiFactory(undefined, undefined, api);
const creator = AuthApiAxiosParamCreator();
const outcome = shallowRef<Outcome>();
const busy = ref(false);
const deleting = ref(false);
const changed = ref(false);
async function request(decision?: ApiV1AuthGuestDecidePostRequest) {
  const body = { attemptId: props.attemptId };
  const { url, options } = decision
    ? await creator.apiV1AuthGuestDecidePost(decision)
    : await creator.apiV1AuthGuestOutcomePost(body);
  const config = createRawAxiosRequestConfig({
    encodedUcan: await buildEncodedUcan(url, options, "get"),
  });
  const response = decision
    ? await factory.apiV1AuthGuestDecidePost(decision, config)
    : await factory.apiV1AuthGuestOutcomePost(body, config);
  return guestSignInOutcome.parse(response.data);
}
async function check(action?: "cancel" | "delete" | "merge") {
  if (busy.value) return;
  busy.value = true;
  deleting.value = false;
  changed.value = false;
  const attemptId = props.attemptId;
  try {
    const decision =
      action === "cancel"
        ? { attemptId, action }
        : action && outcome.value?.kind === "review"
          ? { attemptId, action, review: outcome.value.review }
          : undefined;
    let result: Outcome;
    try {
      result = await request(decision);
    } catch {
      result = await request();
    }
    outcome.value = result;
    if (result.kind === "deleted") showNotifyMessage(t("deletionAccepted"));
    if (result.kind === "merged" || result.kind === "deleted")
      emit("signedIn", result);
    if (result.kind === "cancelled") emit("cancel");
    if (result.kind === "unavailable") {
      const { loginStatus, isCurrent } = await requestBackendAuthStatus();
      if (unmounted || attemptId !== props.attemptId || !isCurrent()) return;
      if (loginStatus.isKnown && loginStatus.isLoggedIn) {
        await completeVerification(loginStatus);
      } else {
        emit("cancel");
      }
    }
    changed.value = !!decision && result.kind === "review";
  } catch {
    outcome.value = undefined;
  } finally {
    busy.value = false;
  }
}
onMounted(() => check());
</script>
