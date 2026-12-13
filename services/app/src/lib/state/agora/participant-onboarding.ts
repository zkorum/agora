import { SvelteMap, SvelteSet } from "svelte/reactivity";

import {
  type PracticeVerificationMethod,
  requiredParticipantVerification,
} from "$logic/agora/participant-verification.js";
import type { CreateProjectInput } from "$logic/agora/project-creation.js";

import type { ParticipationMode } from "../../../../../shared/src/participationMode.js";
import { createParticipantSurveys } from "./participant-surveys.svelte.js";

export type ParticipantOnboardingStep =
  | { kind: "verification"; requirement: Exclude<ParticipationMode, "guest"> }
  | {
      kind: "email_updates";
      scope: "project" | "conversation";
      choose: (enabled: boolean) => void;
    }
  | { kind: "survey" }
  | { kind: "ready" };

export type ConversationEmailPreference = "inherit" | "on" | "off";
interface ConversationScope {
  projectSlug: string;
  conversationId: string;
}
const conversationKey = ({ projectSlug, conversationId }: ConversationScope) =>
  `${projectSlug}/${conversationId}`;

/** Practice credentials and answers belong only to the current facilitator Preview. */
export function createParticipantOnboarding() {
  const verifiedMethods = new SvelteSet<PracticeVerificationMethod>();
  const projectConsent = new SvelteMap<string, boolean>();
  const conversationConsent = new SvelteMap<
    string,
    ConversationEmailPreference
  >();
  function confirmVerification(method: PracticeVerificationMethod) {
    verifiedMethods.add(method);
  }
  const emailPreferences = {
    get verified() {
      return verifiedMethods.has("email");
    },
    confirmEmail() {
      confirmVerification("email");
    },
    projectEnabled: (projectSlug: string) =>
      projectConsent.get(projectSlug) ?? false,
    conversationChoice: (scope: ConversationScope) =>
      conversationConsent.get(conversationKey(scope)) ?? "inherit",
    saveProject({
      projectSlug,
      enabled,
    }: {
      projectSlug: string;
      enabled: boolean;
    }) {
      projectConsent.set(projectSlug, enabled);
    },
    saveConversation({
      choice,
      ...scope
    }: ConversationScope & { choice: ConversationEmailPreference }) {
      conversationConsent.set(conversationKey(scope), choice);
    },
  };
  return {
    emailPreferences,
    // The local equivalent of the server's participation-status read. Views
    // render the resolved step, not a wizard assembled from survey lengths.
    nextStep({
      mode,
      projectSlug,
      conversationId,
      projectEmailUpdates,
      activityEmailUpdates,
      surveyRequired,
    }: {
      mode: ParticipationMode;
      projectSlug: string;
      conversationId: string;
      projectEmailUpdates: CreateProjectInput["emailUpdates"] | undefined;
      activityEmailUpdates: CreateProjectInput["emailUpdates"] | undefined;
      surveyRequired: boolean;
    }): ParticipantOnboardingStep {
      const requirement = requiredParticipantVerification({
        mode,
        verifiedMethods,
      });
      if (requirement) return { kind: "verification", requirement };
      const conversation = { projectSlug, conversationId };
      if (
        (activityEmailUpdates ?? projectEmailUpdates) === "ask" &&
        emailPreferences.verified &&
        // A saved default applies even if only this activity asks. An
        // explicit activity decision (including "inherit") also answers it.
        !projectConsent.has(projectSlug) &&
        !conversationConsent.has(conversationKey(conversation))
      ) {
        const scope =
          projectEmailUpdates === "ask" ? "project" : "conversation";
        return {
          kind: "email_updates",
          scope,
          choose(enabled) {
            if (scope === "project")
              emailPreferences.saveProject({ projectSlug, enabled });
            else
              emailPreferences.saveConversation({
                ...conversation,
                choice: enabled ? "on" : "off",
              });
          },
        };
      }
      return surveyRequired ? { kind: "survey" } : { kind: "ready" };
    },
    confirmVerification,
    surveys: createParticipantSurveys(),
  };
}

export type ParticipantEmailPreferences = ReturnType<
  typeof createParticipantOnboarding
>["emailPreferences"];
