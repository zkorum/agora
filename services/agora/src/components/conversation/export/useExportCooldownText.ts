import { useComponentI18n } from "src/composables/ui/useComponentI18n";
import { computed } from "vue";

import { cooldownBannerTranslations } from "./CooldownBanner.i18n";

export function useExportCooldownText() {
  const { t, locale } = useComponentI18n(cooldownBannerTranslations);
  const relativeTime = computed(
    () => new Intl.RelativeTimeFormat(locale.value)
  );

  function formatWait(remainingMs: number): string {
    const seconds = Math.ceil(remainingMs / 1000);
    if (seconds <= 0) return t("cooldownEnded");

    const when =
      seconds < 60
        ? relativeTime.value.format(seconds, "second")
        : relativeTime.value.format(Math.ceil(seconds / 60), "minute");
    return t("nextExport", { when });
  }

  return { formatWait, viewLast: computed(() => t("viewLast")) };
}
