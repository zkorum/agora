import type { ConversationMultilingualSetting } from "src/shared/types/zod";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  type App,
  createApp,
  defineComponent,
  type FunctionalComponent,
  h,
  nextTick,
  ref,
} from "vue";

vi.mock("quasar", () => ({ useQuasar: () => ({ lang: { rtl: false } }) }));
vi.mock("src/composables/ui/useComponentI18n", () => ({
  useComponentI18n: () => ({ t: (key: string) => key, locale: ref("en") }),
}));
vi.mock("src/components/ui-library/ZKBottomDialogContainer.vue", () => ({
  default: defineComponent(
    (_props, { slots }) =>
      () =>
        h("div", slots.default?.())
  ),
}));
vi.mock("./ConversationLanguageSettingsRow.vue", () => ({
  default: Object.assign(
    (
      props: { title: string; clickable: boolean; disabled: boolean },
      { emit, slots }: Parameters<FunctionalComponent>[1]
    ) =>
      h("div", [
        props.clickable
          ? h(
              "button",
              { disabled: props.disabled, onClick: () => emit("click") },
              props.title
            )
          : null,
        slots.actions?.(),
      ]),
    { props: ["title", "clickable", "disabled"], emits: ["click"] }
  ),
}));
vi.mock("./ConversationAdditionalLanguagesDialog.vue", () => ({
  default: () => null,
}));

import ConversationLanguageSettingDialog from "./ConversationLanguageSettingDialog.vue";

let app: App | undefined;
afterEach(() => {
  app?.unmount();
  document.body.replaceChildren();
});

describe("project language settings", () => {
  it("requires translation for new targets and preserves legacy manual languages after premium expiry", async () => {
    const entitled = ref(true);
    const legacyManualLanguageCodes = ref<
      ConversationMultilingualSetting["additionalLanguageCodes"]
    >([]);
    const setting = ref<ConversationMultilingualSetting>({
      dynamicTranslationEnabled: true,
      additionalLanguageCodes: ["fr"],
    });
    const host = document.createElement("div");
    document.body.append(host);
    app = createApp(
      defineComponent(
        () => () =>
          h(ConversationLanguageSettingDialog, {
            showDialog: true,
            canUseDynamicTranslation: entitled.value,
            legacyManualLanguageCodes: legacyManualLanguageCodes.value,
            multilingualSetting: setting.value,
            "onUpdate:multilingualSetting": (value) => {
              setting.value = value;
            },
          })
      )
    );
    app.component(
      "QDialog",
      defineComponent(
        (_props, { slots }) =>
          () =>
            h("div", slots.default?.())
      )
    );
    app.component("QIcon", () => null);
    app.component(
      "QToggle",
      Object.assign(
        (
          props: { modelValue: boolean; disable: boolean },
          { emit }: Parameters<FunctionalComponent>[1]
        ) =>
          h("button", {
            "data-translation": props.modelValue,
            disabled: props.disable,
            onClick: () => emit("update:modelValue", !props.modelValue),
          }),
        { props: ["modelValue", "disable"], emits: ["update:modelValue"] }
      )
    );
    app.mount(host);
    const toggle = () =>
      host.querySelector<HTMLButtonElement>('[data-translation="true"]');
    expect(toggle()?.disabled).toBe(true);
    legacyManualLanguageCodes.value = ["fr"];
    setting.value = { ...setting.value, additionalLanguageCodes: ["fr", "es"] };
    await nextTick();
    expect(toggle()?.disabled).toBe(true);
    setting.value = { ...setting.value, additionalLanguageCodes: ["fr"] };
    entitled.value = false;
    await nextTick();
    expect(toggle()?.disabled).toBe(false);
    expect(host.querySelector<HTMLButtonElement>("button")?.disabled).toBe(
      false
    );
    host.querySelector<HTMLButtonElement>('[data-translation="true"]')?.click();
    await nextTick();
    expect(setting.value).toEqual({
      dynamicTranslationEnabled: false,
      additionalLanguageCodes: ["fr"],
    });
    expect(host.querySelector("[data-translation]")).toBeNull();
    entitled.value = true;
    setting.value = { ...setting.value, additionalLanguageCodes: [] };
    await nextTick();
    expect(host.querySelector<HTMLButtonElement>("button")?.disabled).toBe(
      true
    );
    host
      .querySelector<HTMLButtonElement>('[data-translation="false"]')
      ?.click();
    await nextTick();
    expect(host.querySelector<HTMLButtonElement>("button")?.disabled).toBe(
      false
    );
  });
});
