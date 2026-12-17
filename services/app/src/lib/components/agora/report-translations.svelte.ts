import { createContext } from "svelte";

import type { ContributionDisplay } from "#lib/api/contribution-translation.js";
import type { Locale } from "#lib/paraglide/runtime.js";

import { getTranslationRequests } from "./translation-requests.svelte.js";

export interface TranslationChoice {
  surveyScope?: string;
  alternate: ContributionDisplay["content"];
  showAlternate: boolean;
}

const [getChoices, setChoices, hasChoices] = createContext<{
  get: (display: ContributionDisplay) => TranslationChoice | undefined;
  set: (input: {
    display: ContributionDisplay;
    choice: TranslationChoice;
  }) => void;
}>();

export function getReportChoices() {
  return hasChoices() ? getChoices() : undefined;
}

export function provideReportTranslations(getLocale: () => Locale) {
  const requests = getTranslationRequests();
  const locale = $derived(getLocale());
  const report = $derived({
    owner: requests.owner,
    locale,
    choices: new WeakMap<ContributionDisplay, TranslationChoice>(),
  });

  // Search can read every row before the first toggle. Track one revision
  // for the report, and allocate entries only for explicit choices.
  let revision = $state(0);
  const choices = setChoices({
    get(display) {
      if (revision && display.translationControl?.canRequestAlternate)
        return report.choices.get(display);
    },
    set({ display, choice }) {
      if (!display.translationControl?.canRequestAlternate) return;
      const { choices } = report;
      choices.set(display, choice);
      revision++;
    },
  });

  return function selectedText(
    display: ContributionDisplay,
  ): string | undefined {
    const choice = choices.get(display);
    const alternate = choice?.showAlternate ? choice.alternate : undefined;
    return alternate && "content" in alternate ? alternate.content : undefined;
  };
}
