import { queryOptions } from "@tanstack/svelte-query";
import { z } from "zod";

import {
  type CreateProjectInput,
  projectLanguageSettingsSchema,
} from "$logic/agora/project-creation.js";

import { throwIfAborted } from "../../../../shared/src/browser/abort.js";
import { projectSlugIdSchema } from "../../../../shared/src/types/project-links.js";
import { hasHttpStatus } from "./api-request-error.js";
import type { Client } from "./generated/client/index.js";
import {
  postApiV1ProjectManagementCreate,
  postApiV1ProjectManagementCreateOptions,
} from "./generated/sdk.gen.js";
import type { PostApiV1ProjectManagementCreateOptionsResponse } from "./generated/types.gen.js";
import { safeReadRetry } from "./safe-read-retry.js";

export type ProjectCreationOrganization =
  PostApiV1ProjectManagementCreateOptionsResponse["organizations"][number];

export interface ProjectCreationApi<Project> {
  getCreationOptions: () => Promise<{
    organizations: readonly ProjectCreationOrganization[];
    defaultOwner: string | undefined;
  }>;
  create: (form: CreateProjectInput) => Promise<
    | { success: true; project: Project }
    | {
        success: false;
        reason:
          "project_slug_already_exists" | "organization_not_allowed" | "check";
      }
  >;
}

export const projectCreationOptionsKey = "project-creation-options";

export function projectCreationOptions({
  client,
  userId,
  onError,
}: {
  client: Client;
  userId: string;
  onError?: (error: unknown) => void;
}) {
  return queryOptions({
    queryKey: [projectCreationOptionsKey, userId],
    meta: { privateResultsUserId: userId },
    queryFn: async ({ signal }) => {
      try {
        const { data } = await postApiV1ProjectManagementCreateOptions({
          client,
          signal,
          body: {},
          throwOnError: true,
        });
        throwIfAborted(signal);
        return data;
      } catch (error) {
        throwIfAborted(signal);
        onError?.(error);
        if (hasHttpStatus(error, [401, 403, 404])) return null;
        throw error;
      }
    },
    ...safeReadRetry,
    staleTime: 0,
  });
}

export async function submitProjectCreation({
  client,
  projectSlugId,
  form,
}: {
  client: Client;
  projectSlugId: string;
  form: CreateProjectInput;
}) {
  const contactEmail = form.contact?.email;
  if (form.emailUpdates === "ask" && !contactEmail)
    throw new Error("Email updates require a contact email");
  const { data } = await postApiV1ProjectManagementCreate({
    client,
    body: {
      projectSlugId,
      ownerOrganizationSlugIds: [...form.owners],
      projectTitle: form.projectTitle,
      body: form.body,
      participationMode: form.authentication,
      languageSettings: projectLanguageSettingsSchema.parse(
        form.languageSettings,
      ),
      emailUpdates:
        form.emailUpdates === "ask" && contactEmail
          ? { enabled: true, contactEmail }
          : { enabled: false },
    },
    throwOnError: true,
  });
  return data.projectSlugId === projectSlugId;
}

const pendingProjectCreation = z.strictObject({
  projectSlugId: projectSlugIdSchema,
});
export type PendingProjectCreation = z.infer<typeof pendingProjectCreation>;
const storageKey = "agora.pending-project-creation";

export function readPendingProjectCreation(userId: string) {
  try {
    const stored = sessionStorage.getItem(`${storageKey}:${userId}`);
    if (stored)
      return pendingProjectCreation.safeParse(JSON.parse(stored)).data;
  } catch {
    // The current visit can still check its in-memory reference.
  }
}

export function storePendingProjectCreation({
  userId,
  pending,
}: {
  userId: string;
  pending: PendingProjectCreation | undefined;
}) {
  try {
    const key = `${storageKey}:${userId}`;
    if (pending) sessionStorage.setItem(key, JSON.stringify(pending));
    else sessionStorage.removeItem(key);
  } catch {
    // Some browsers disable tab storage.
  }
}
