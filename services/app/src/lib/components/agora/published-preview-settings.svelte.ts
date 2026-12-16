import { createContext } from "svelte";
import { SvelteSet } from "svelte/reactivity";

import type {
  MappingResultPreference,
  ParticipationSettings,
} from "#lib/api/published-mapping-setup.js";
import type { ResultsVisibility } from "#lib/api/results-visibility.js";

import type { ProjectSurvey } from "../../../../../shared/src/projectSurvey.js";
import type {
  activitySurveyFromConfig,
  ChoiceDisplays,
} from "./activity-survey-config.js";
import type { QvPluralDraft } from "./qv-plural-draft.js";

interface SurveyDraft {
  version: string;
  original: ReturnType<typeof activitySurveyFromConfig>;
  displays: ChoiceDisplays;
  survey: ProjectSurvey | undefined;
}

function slot<T>() {
  let value = $state.raw<T>();
  return {
    get current() {
      return value;
    },
    set(next: T | undefined) {
      value = next;
    },
  };
}

function createSettings() {
  const participation = slot<{
    expected: ParticipationSettings["choice"];
    preferences?: {
      expected: ParticipationSettings["preferences"];
      changes: Partial<ParticipationSettings["preferences"]>;
    };
    choice: ParticipationSettings["choice"];
    preModeration?: { expected: boolean | null; override: boolean | null };
  }>();
  const survey = slot<SurveyDraft>();
  const visibility = slot<{
    expected: ResultsVisibility;
    value: ResultsVisibility;
  }>();
  const mappingPreference = slot<{
    expected: MappingResultPreference["version"];
    requestedInputMode?: MappingResultPreference["version"]["defaultInputMode"];
    inputMode: MappingResultPreference["version"]["defaultInputMode"];
  }>();
  const plural = slot<{ revision: number; draft: QvPluralDraft }>();
  const sections = [
    participation,
    survey,
    visibility,
    mappingPreference,
    plural,
  ];
  return {
    participation,
    survey,
    visibility,
    mappingPreference,
    plural,
    get dirty() {
      return sections.some((section) => section.current !== undefined);
    },
    discard() {
      for (const section of sections) section.set(undefined);
    },
  };
}

interface Section {
  dirty: () => boolean;
  busy: () => boolean;
  canKeep: () => boolean;
  keep: () => void;
}

function createOpening() {
  const sections = new SvelteSet<Section>();
  return {
    register(section: Section) {
      sections.add(section);
      return () => {
        sections.delete(section);
      };
    },
    get dirty() {
      return [...sections].some((section) => section.dirty());
    },
    get busy() {
      return [...sections].some((section) => section.busy());
    },
    get canKeep() {
      return [...sections].every((section) => section.canKeep());
    },
    keep() {
      for (const section of sections) section.keep();
    },
  };
}
export const [getPublishedSettingsOpening, setPublishedSettingsOpening] =
  createContext<ReturnType<typeof createOpening>>();
export function providePublishedSettingsOpening() {
  const opening = createOpening();
  setPublishedSettingsOpening(opening);
  return opening;
}

export const [getPublishedPreviewSettings, setPublishedPreviewSettings] =
  createContext<ReturnType<typeof createSettings>>();

export function providePublishedPreviewSettings() {
  const settings = createSettings();
  setPublishedPreviewSettings(settings);
  return settings;
}
