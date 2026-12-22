<template>
  <!-- @vue-expect-error Quasar q-input types modelValue as string | number | null -->
  <q-input
    v-model="userName"
    :label="t('usernameLabel')"
    :maxlength="MAX_LENGTH_USERNAME"
    :error="!isValidUsername"
    :error-message="userNameInvalidMessage"
    no-error-icon
    @update:model-value="nameContainsValidCharacters"
  >
    <template #append>
      <div class="inputButtons">
        <q-icon v-if="isValidUsername" name="mdi-check" text-color="red" />
        <ZKButton
          button-type="icon"
          icon="mdi-dice-6"
          :aria-label="t('generateUsername')"
          color="black"
          flat
          :disable="isSubmitButtonLoading"
          @click="refreshName()"
        />
      </div>
    </template>

    <template #error>
      {{ validationMessage }}
    </template>
  </q-input>

  <ZKButton
    v-if="showSubmitButton"
    button-type="largeButton"
    :disable="!isValidUsername"
    :label="t('updateButton')"
    color="primary"
    @click="submitButtonClicked()"
  />
</template>

<script setup lang="ts">
import { storeToRefs } from "pinia";
import { useComponentI18n } from "src/composables/ui/useComponentI18n";
import { MAX_LENGTH_USERNAME, MIN_LENGTH_USERNAME } from "src/shared/shared";
import { usernameRegex, zodUsername } from "src/shared/types/zod";
import { useUserStore } from "src/stores/user";
import { useBackendAccountApi } from "src/utils/api/account";
import { useCommonApi } from "src/utils/api/common";
import { useNotify } from "src/utils/ui/notify";
import { onMounted, ref, watch } from "vue";

import ZKButton from "../ui-library/ZKButton.vue";
import {
  type UsernameChangeTranslations,
  usernameChangeTranslations,
} from "./UsernameChange.i18n";

defineProps<{
  showSubmitButton: boolean;
}>();

const emit = defineEmits<{
  isValidUsername: [value: boolean];
  userName: [value: string];
}>();

const { profileData } = storeToRefs(useUserStore());
const { loadUserProfile } = useUserStore();

const userNameInvalidMessage = ref("");
const isValidUsername = ref(true);

const { isUsernameInUse, generateUnusedRandomUsername, submitUsernameChange } =
  useBackendAccountApi();

const { handleAxiosErrorStatusCodes } = useCommonApi();

const { showNotifyMessage } = useNotify();

const validationMessage = ref("");

const userName = ref("");

const isSubmitButtonLoading = ref(false);

const { t } = useComponentI18n<UsernameChangeTranslations>(
  usernameChangeTranslations
);

onMounted(async () => {
  await loadUserProfile();
  userName.value = profileData.value.userName;
});

watch(userName, () => {
  emit("userName", userName.value);
});

watch(isValidUsername, () => {
  emit("isValidUsername", isValidUsername.value);
});

async function submitButtonClicked() {
  isSubmitButtonLoading.value = true;
  const response = await submitUsernameChange(
    userName.value,
    profileData.value.userName
  );
  if (response.status == "success") {
    if (response.data) {
      showNotifyMessage(t("usernameChanged"));
    } else {
      showNotifyMessage(t("usernameAlreadyInUse"));
    }
  } else {
    handleAxiosErrorStatusCodes({
      axiosErrorCode: response.code,
      defaultMessage: t("submitError"),
    });
  }
  isSubmitButtonLoading.value = false;
}

async function nameContainsValidCharacters(): Promise<boolean> {
  try {
    const validationResult = zodUsername.safeParse(userName.value);
    if (!validationResult.success) {
      userNameInvalidMessage.value = getUsernameValidationMessage(
        userName.value
      );
      isValidUsername.value = false;
      return false;
    }

    const checkedName = userName.value;
    isValidUsername.value = false;
    userNameInvalidMessage.value = "";
    const isInUse = await isUsernameInUse(checkedName);
    if (checkedName !== userName.value) return false;
    if (isInUse === null) {
      return false;
    }
    if (isInUse) {
      if (userName.value == profileData.value.userName) {
        isValidUsername.value = true;
        userNameInvalidMessage.value = "";
        return true;
      } else {
        isValidUsername.value = false;
        userNameInvalidMessage.value = t("usernameCurrentlyInUse");
        return false;
      }
    } else {
      isValidUsername.value = true;
      userNameInvalidMessage.value = "";
      return true;
    }
  } catch {
    isValidUsername.value = false;
    return false;
  }
}

function getUsernameValidationMessage(username: string): string {
  if (!usernameRegex.test(username)) {
    return t("invalidCharacters");
  }
  if (!/[a-z0-9]/.test(username)) {
    return t("letterOrNumberRequired");
  }
  if (/__+/.test(username)) {
    return t("consecutiveUnderscores");
  }
  if (username.length < MIN_LENGTH_USERNAME) {
    return t("tooShort", { min: MIN_LENGTH_USERNAME });
  }
  if (username.length > MAX_LENGTH_USERNAME) {
    return t("tooLong", { max: MAX_LENGTH_USERNAME });
  }
  if (username.startsWith("ext")) {
    return t("reservedPrefix");
  }
  if (
    username === "agora" ||
    username === "zkorum" ||
    username === "agoracitizennetwork" ||
    username === "agora_citizen_network"
  ) {
    return t("reservedUsername");
  }
  return t("invalidUsername");
}

async function refreshName() {
  const response = await generateUnusedRandomUsername();
  if (response) {
    userName.value = response;
    isValidUsername.value = true;
  }
}
</script>

<style scoped lang="scss">
.inputButtons {
  display: flex;
  gap: 1rem;
  align-items: center;
}
</style>
