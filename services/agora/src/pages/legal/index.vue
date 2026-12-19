<template>
  <div>
    <Teleport v-if="isActive" to="#page-header">
      <StandardMenuBar :title="t('title')" :center-content="true" />
    </Teleport>

    <nav :aria-label="t('title')">
      <ListSection :settings-item-list="documents" />
      <ListSection :settings-item-list="privacyTopics" />
    </nav>

    <section class="publisher">
      <h2>{{ t("publisher") }}</h2>
      <a
        href="https://annuaire-entreprises.data.gouv.fr/entreprise/zkorum-984736173"
        dir="ltr"
        >ZKorum SAS</a
      >
      <address lang="fr" dir="ltr">
        99 avenue Achille Peretti<br />
        92200 Neuilly-sur-Seine, France
      </address>
      <p>
        {{ t("capital") }}: <bdi dir="ltr">10&nbsp;000&nbsp;€</bdi><br />
        <bdi lang="fr" dir="ltr">SIREN : 984&nbsp;736&nbsp;173</bdi><br />
        <bdi lang="fr" dir="ltr">TVA : FR05984736173</bdi>
      </p>
      <a href="mailto:legal@zkorum.com" dir="ltr">legal@zkorum.com</a>
    </section>
  </div>
</template>

<script setup lang="ts">
import { StandardMenuBar } from "src/components/navigation/header/variants";
import ListSection from "src/components/ui-library/ListSection.vue";
import { usePageLayout } from "src/composables/layout/usePageLayout";
import { useComponentI18n } from "src/composables/ui/useComponentI18n";
import type { SettingsNavigationItem } from "src/utils/component/settings/settings";
import { computed } from "vue";

import { settingsTranslations } from "../settings/index.i18n";
import { legalTranslations } from "./index.i18n";
import { privacyTopics as topics } from "./privacy/topics";

const { isActive } = usePageLayout({ reducedWidth: true, addBottomPadding: true });
const { t } = useComponentI18n(legalTranslations);
const { t: settings } = useComponentI18n(settingsTranslations);

const documents = computed<SettingsNavigationItem[]>(() => [
  { type: "navigation", label: settings("privacyPolicy"), to: "/legal/privacy/" },
  { type: "navigation", label: settings("termsOfService"), to: "/legal/terms/" },
  {
    type: "navigation",
    label: settings("communityGuidelines"),
    to: "/legal/guidelines/",
  },
]);

const privacyTopics = computed<SettingsNavigationItem[]>(() =>
  topics.map((topic) => ({
    type: "navigation",
    label: t(topic),
    to: { name: "/legal/privacy/", hash: `#${topic}` },
  }))
);
</script>

<style scoped lang="scss">
.publisher {
  padding-inline: 1rem;
  line-height: 1.6;

  h2 {
    font-size: 1.1rem;
    font-weight: var(--font-weight-semibold);
    line-height: 1.4;
    margin-block: 0 0.75rem;
  }

  address {
    font-style: normal;
    text-align: match-parent;
  }

  p {
    margin-block: 0.75rem;
  }

  a {
    color: $primary;
    text-decoration: underline;
  }
}
</style>
