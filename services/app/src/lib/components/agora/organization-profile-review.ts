import type {
  OrganizationProfileEdit,
  OrganizationProfileImageField,
  OrganizationProfileLocalization,
  OrganizationProfileText,
} from "#lib/api/organization-profile-edit.js";
import {
  compareEdit,
  type EditChoice,
  type EditValues,
} from "$logic/shared/compare-edit.js";

export interface OrganizationImageReplacement {
  readonly kind: "replace";
  readonly purpose: OrganizationProfileImageField;
  readonly file: File;
}
type ImageEdit = { kind: "remove" } | OrganizationImageReplacement;
export interface OrganizationProfileDraft {
  base: OrganizationProfileEdit;
  // An omitted website keeps the saved value; an empty string removes it.
  websiteUrl?: string;
  original: OrganizationProfileText;
  localizations: OrganizationProfileLocalization[];
  images: Partial<Record<OrganizationProfileImageField, ImageEdit>>;
}

type Language = OrganizationProfileLocalization["languageCode"];
type TextField = keyof OrganizationProfileText;
type SharedField = OrganizationProfileImageField | "websiteUrl";
type Key = SharedField | `${Language}:${TextField | "translation"}`;
export type ProfileChoices = ReadonlyMap<Key, EditChoice>;
export type ProfileValue = string | File | OrganizationProfileEdit["logo"];
type Conflict = EditValues<ProfileValue> & {
  key: Key;
  field: SharedField | TextField | "translation";
  languageCode?: Language;
};

export type ProfileReview =
  | { kind: "ready"; draft: OrganizationProfileDraft }
  | { kind: "language-changed"; current: OrganizationProfileEdit }
  | {
      kind: "conflict";
      current: OrganizationProfileEdit;
      conflicts: Conflict[];
    };

export function reviewOrganizationProfile({
  draft,
  current,
  stagedAssets,
  choices,
}: {
  draft: OrganizationProfileDraft;
  current: OrganizationProfileEdit;
  stagedAssets: WeakMap<OrganizationImageReplacement, string>;
  choices?: ProfileChoices;
}): ProfileReview {
  // The original and translations would target different languages. Never
  // reinterpret a draft as edits to a different original.
  if (draft.base.defaultLanguageCode !== current.defaultLanguageCode)
    return { kind: "language-changed", current };

  const conflicts: Conflict[] = [];
  function choose(conflict: Conflict) {
    const choice = choices?.get(conflict.key);
    if (!choice) conflicts.push(conflict);
    return choice;
  }

  function text({
    languageCode,
    before,
    saved,
    edited,
  }: {
    languageCode: Language;
    before?: OrganizationProfileText;
    saved: OrganizationProfileText;
    edited: OrganizationProfileText;
  }): OrganizationProfileText {
    function value(field: TextField) {
      const values = {
        original: before?.[field] ?? "",
        current: saved[field],
        mine: edited[field].trim(),
      };
      const result = compareEdit(values);
      const choice =
        result === "conflict"
          ? choose({
              ...values,
              key: `${languageCode}:${field}`,
              languageCode,
              field,
            })
          : result;
      return choice === "mine" ? edited[field] : saved[field];
    }
    return {
      displayName: value("displayName"),
      description: value("description"),
    };
  }

  const original = text({
    languageCode: current.defaultLanguageCode,
    before: draft.base.original,
    saved: current.original,
    edited: draft.original,
  });
  const localizations = current.localizations.map((item) => ({ ...item }));
  for (const edited of draft.localizations) {
    const { languageCode } = edited;
    const before = draft.base.localizations.find(
      (item) => item.languageCode === languageCode,
    );
    const saved = localizations.find(
      (item) => item.languageCode === languageCode,
    );
    if (saved) {
      Object.assign(saved, text({ languageCode, before, saved, edited }));
    } else if (!before) {
      localizations.push({ ...edited });
    } else if (
      before.displayName !== edited.displayName.trim() ||
      before.description !== edited.description.trim()
    ) {
      // Recreating a removed translation is one decision, not a way to
      // publish just a description without its required display name.
      if (
        choose({
          key: `${languageCode}:translation`,
          field: "translation",
          languageCode,
          original: `${before.displayName}\n${before.description}`,
          current: undefined,
          mine: `${edited.displayName}\n${edited.description}`,
        }) === "mine"
      )
        localizations.push({ ...edited });
    }
  }

  const website = {
    original: draft.base.websiteUrl ?? "",
    current: current.websiteUrl ?? "",
    mine: draft.websiteUrl?.trim() ?? draft.base.websiteUrl ?? "",
  };
  const websiteResult = compareEdit(website);
  const websiteChoice =
    websiteResult === "conflict"
      ? choose({ ...website, key: "websiteUrl", field: "websiteUrl" })
      : websiteResult;
  const websiteUrl = websiteChoice === "mine" ? website.mine : undefined;

  const images: OrganizationProfileDraft["images"] = {};
  const identity = (image: OrganizationProfileEdit["logo"]) =>
    image?.assetSlugId ?? image?.url;
  for (const field of [
    "logo",
    "cover",
  ] satisfies OrganizationProfileImageField[]) {
    const change = draft.images[field];
    if (!change) continue;
    const replacement = change.kind === "replace" ? change : undefined;
    const result = compareEdit({
      original: identity(draft.base[field]),
      current: identity(current[field]),
      mine: replacement
        ? (stagedAssets.get(replacement) ?? replacement.file)
        : undefined,
    });
    const choice =
      result === "conflict"
        ? choose({
            key: field,
            field,
            original: draft.base[field],
            current: current[field],
            mine: replacement?.file,
          })
        : result;
    if (choice === "mine") images[field] = change;
  }
  return conflicts.length
    ? { kind: "conflict", current, conflicts }
    : {
        kind: "ready",
        draft: { base: current, original, websiteUrl, localizations, images },
      };
}
