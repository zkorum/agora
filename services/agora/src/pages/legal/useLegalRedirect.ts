import { type LegalPath, legalUrl } from "src/utils/url/legalUrl";
import { onMounted } from "vue";
import { useI18n } from "vue-i18n";
import { useRoute } from "vue-router";

export function useLegalRedirect(path: LegalPath): void {
  const route = useRoute();
  const { locale } = useI18n();
  onMounted(() => {
    const destination = new URL(
      legalUrl({ path, locale: locale.value }),
      window.location.origin
    );
    destination.hash = route.hash;
    if (destination.href === window.location.href) {
      window.location.reload();
      return;
    }
    window.location.replace(destination.href);
  });
}
