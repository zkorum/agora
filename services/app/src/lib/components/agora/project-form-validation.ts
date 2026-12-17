import * as m from "#lib/paraglide/messages.js";
import { projectParticipantContactSchema } from "$logic/agora/project-contact.js";
import {
  type ProjectLanguageCode,
  projectLanguageSettingsSchema,
  projectTargetLanguageLimit,
  projectTitleSchema,
} from "$logic/agora/project-creation.js";
import type { getProjectBodyStatus } from "$logic/agora/project-rich-text.js";

import { projectBodyError } from "./project-presentation.js";

type Section = "details" | "email" | "access" | "languages";

// novalidate lets us show all sections at once. The browser's email syntax
// and the API's are not identical, so both must accept the submitted address.
export function getNativeEmailTypeMismatch(form: EventTarget | null) {
  const email =
    form instanceof HTMLFormElement
      ? form.elements.namedItem("contactEmail")
      : undefined;
  return email instanceof HTMLInputElement && email.validity.typeMismatch;
}

function titleError(title: string) {
  const issue = projectTitleSchema.safeParse(title).error?.issues[0];
  if (!issue) return undefined;
  return issue.code === "too_big"
    ? m.gathering_format_max_characters({ limit: Number(issue.maximum) })
    : m.project_form_name_required();
}

// Visit editable controls in their rendered order.
export function validateProjectForm<SectionId extends string>({
  id,
  navigation,
  projectTitle,
  bodyStatus,
  contactEmail,
  emailRequired,
  emailTypeMismatch,
  emailSection,
  targetLanguageCodes,
}: {
  id: string;
  navigation: readonly { id: SectionId; label: string }[];
  projectTitle: string;
  bodyStatus: ReturnType<typeof getProjectBodyStatus>;
  contactEmail: string | undefined;
  emailRequired: boolean;
  emailTypeMismatch: boolean;
  emailSection: "access" | "email";
  targetLanguageCodes: ProjectLanguageCode[];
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
  const sections = navigation.flatMap(({ id: section, label }) => {
    const targetId = firstInSection.get(section);
    return targetId ? [{ section, label, targetId }] : [];
  });
  return { errors, sections };
}
