import * as m from "#lib/paraglide/messages.js";
import {
  getProjectAttributionInput,
  type ProjectAttributionDraft,
  projectAttributionSchema,
} from "$logic/agora/project-attribution.js";
import { projectParticipantContactSchema } from "$logic/agora/project-contact.js";
import {
  type ProjectLanguageCode,
  projectLanguageSettingsSchema,
  projectTargetLanguageLimit,
  projectTitleSchema,
} from "$logic/agora/project-creation.js";
import type { getProjectBodyStatus } from "$logic/agora/project-rich-text.js";

import {
  type getActiveProjectLocalizationDrafts,
  projectBodyError,
} from "./project-presentation.js";

type Section = "details" | "organizations" | "email" | "access" | "languages";

// novalidate lets us show all sections at once. The browser's email syntax
// and the API's are not identical, so both must accept the submitted address.
export function getNativeEmailTypeMismatch(form: EventTarget | null) {
  const email =
    form instanceof HTMLFormElement
      ? form.elements.namedItem("contactEmail")
      : undefined;
  return email instanceof HTMLInputElement && email.validity.typeMismatch;
}

export function getProjectOrganizationErrors({
  owners,
  credits,
  allowedOwnerSlugs,
  allowedCreditSlugs,
}: {
  owners: readonly { id: number; slug: string }[];
  credits: readonly ProjectAttributionDraft[];
  allowedOwnerSlugs: ReadonlySet<string>;
  allowedCreditSlugs: ReadonlySet<string>;
}) {
  const errors = new Map<string, string>();
  const selectedOwners = new Set<string>();
  for (const owner of owners) {
    if (selectedOwners.has(owner.slug))
      errors.set(`owner-${owner.id}`, m.project_create_choose_organization());
    else if (!allowedOwnerSlugs.has(owner.slug))
      errors.set(
        `owner-${owner.id}`,
        owner.slug
          ? m.project_create_organization_error()
          : m.project_create_choose_organization(),
      );
    selectedOwners.add(owner.slug);
  }
  const creditKeys = new Set<string>();
  for (const draft of credits) {
    if (draft.source === "organization") {
      if (!allowedCreditSlugs.has(draft.organizationSlug))
        errors.set(
          `credit-name-${draft.id}`,
          draft.organizationSlug
            ? m.project_create_organization_error()
            : m.project_create_choose_organization(),
        );
      else {
        const key = `${draft.role}:${draft.organizationSlug}`;
        if (creditKeys.has(key))
          errors.set(
            `credit-role-${draft.id}`,
            m.project_form_duplicate_credit(),
          );
        creditKeys.add(key);
      }
      continue;
    }
    const { error } = projectAttributionSchema.safeParse(
      getProjectAttributionInput(draft),
    );
    for (const issue of error?.issues ?? []) {
      const [field] = issue.path;
      if (
        field !== "displayName" &&
        field !== "description" &&
        field !== "websiteUrl" &&
        field !== "imagePath"
      )
        continue;
      errors.set(
        `credit-${field === "displayName" ? "name" : field}-${draft.id}`,
        issue.code === "too_big"
          ? m.gathering_format_max_characters({
              limit: Number(issue.maximum),
            })
          : field === "displayName"
            ? m.project_form_credit_name_required()
            : m.project_form_https_url(),
      );
    }
  }
  return errors;
}

function titleError(title: string) {
  const issue = projectTitleSchema.safeParse(title).error?.issues[0];
  if (!issue) return undefined;
  return issue.code === "too_big"
    ? m.gathering_format_max_characters({ limit: Number(issue.maximum) })
    : m.project_form_name_required();
}

// Visit editable controls in their rendered order. Reuse the editors' body
// statuses; the full transforming schema runs only on actual submission.
export function validateProjectForm<SectionId extends string>({
  id,
  navigation,
  projectTitle,
  bodyStatus,
  contactEmail,
  emailRequired,
  emailTypeMismatch,
  emailSection,
  localizations,
  targetLanguageCodes,
  organizationErrors,
}: {
  id: string;
  navigation: readonly { id: SectionId; label: string }[];
  projectTitle: string;
  bodyStatus: ReturnType<typeof getProjectBodyStatus>;
  contactEmail: string | undefined;
  emailRequired: boolean;
  emailTypeMismatch: boolean;
  emailSection: "access" | "email";
  localizations: ReturnType<typeof getActiveProjectLocalizationDrafts>;
  targetLanguageCodes: ProjectLanguageCode[];
  organizationErrors?: ReadonlyMap<string, string>;
}) {
  const errors = new Map<string, string>();
  const firstInSection = new Map<string, string>();
  function add(section: Section, field: string, message: string | undefined) {
    if (!message) return;
    const targetId = `${id}-${field}`;
    errors.set(targetId, message);
    if (!firstInSection.has(section)) firstInSection.set(section, targetId);
  }
  add("details", "name", titleError(projectTitle));
  add("details", "body", projectBodyError(bodyStatus.failure));
  if (organizationErrors) {
    for (const [field, message] of organizationErrors)
      add("organizations", field, message);
  }
  if (emailRequired || contactEmail?.trim()) {
    if (
      emailTypeMismatch ||
      !projectParticipantContactSchema.shape.email.safeParse(contactEmail)
        .success
    )
      add(emailSection, "contact-email", m.project_form_email_invalid());
  }
  if (
    !projectLanguageSettingsSchema.shape.targetLanguageCodes.safeParse(
      targetLanguageCodes,
    ).success
  )
    add(
      "languages",
      "target-languages",
      m.project_create_language_limit({ limit: projectTargetLanguageLimit }),
    );
  for (const { draft, status, translationRequired } of localizations) {
    if (!translationRequired) continue;
    add(
      "languages",
      `name-${draft.languageCode}`,
      titleError(draft.projectTitle),
    );
    add(
      "languages",
      `body-${draft.languageCode}`,
      projectBodyError(status.failure) ??
        (bodyStatus.html && !status.html
          ? m.project_form_translated_body_required()
          : undefined),
    );
  }
  const sections = navigation.flatMap(({ id: section, label }) => {
    const targetId = firstInSection.get(section);
    return targetId ? [{ section, label, targetId }] : [];
  });
  return { errors, sections };
}
