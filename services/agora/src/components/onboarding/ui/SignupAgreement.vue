<template>
  <span>
    {{ variant === "verify" ? t("agreementTextVerify") : t("agreementText") }}
    <span class="hrefLink">
      <a
        :href="legalUrl({ path: '/legal/terms', locale })"
        target="_blank"
        rel="noopener noreferrer"
      >
        {{ t("termsOfService") }}</a
      >
    </span>
    {{ t("and") }}
    <span class="hrefLink">
      <a
        :href="legalUrl({ path: '/legal/privacy', locale })"
        target="_blank"
        rel="noopener noreferrer"
      >
        {{ t("privacyPolicy") }}</a
      > </span
    >.
  </span>
</template>

<script setup lang="ts">
import { useComponentI18n } from "src/composables/ui/useComponentI18n";
import { legalUrl } from "src/utils/url/legalUrl";

import {
  type SignupAgreementTranslations,
  signupAgreementTranslations,
} from "./SignupAgreement.i18n";

withDefaults(
  defineProps<{
    variant?: "login" | "verify";
  }>(),
  {
    variant: "login",
  }
);

const { t, locale } = useComponentI18n<SignupAgreementTranslations>(
  signupAgreementTranslations
);
</script>

<style lang="scss" scoped>
.hrefLink > a {
  color: $primary;
  text-decoration: underline;
  font-weight: var(--font-weight-medium);
}
</style>
