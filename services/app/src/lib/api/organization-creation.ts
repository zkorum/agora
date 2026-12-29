import { shortSlugIdSchema } from "../../../../shared/src/types/zod-slug-id.js";
import { ApiRequestError } from "./api-request-error.js";
import type { Client } from "./generated/client/index.js";
import { postApiV1OrganizationManagementCreate } from "./generated/sdk.gen.js";
import type { PostApiV1OrganizationManagementCreateData } from "./generated/types.gen.js";

type OrganizationCreateBody = PostApiV1OrganizationManagementCreateData["body"];
export type OrganizationCreationCheck =
  "idle" | "failed" | "retry" | "unavailable";

export async function submitOrganizationCreation({
  client,
  body,
}: {
  client: Client;
  body: OrganizationCreateBody;
}) {
  const { data } = await postApiV1OrganizationManagementCreate({
    client,
    body,
    throwOnError: true,
  });
  if (data.organizationSlugId !== body.organizationSlugId)
    throw new ApiRequestError({ kind: "invalid-response" });
}

const storageKey = "agora.pending-organization-creation";

export function readPendingOrganizationCreation(userId: string) {
  try {
    return shortSlugIdSchema.safeParse(
      sessionStorage.getItem(`${storageKey}:${userId}`),
    ).data;
  } catch {
    return undefined;
  }
}

export function storePendingOrganizationCreation({
  userId,
  pending,
}: {
  userId: string;
  pending: string | undefined;
}) {
  try {
    const key = `${storageKey}:${userId}`;
    if (pending) sessionStorage.setItem(key, pending);
    else sessionStorage.removeItem(key);
  } catch {
    // Some browsers disable tab storage.
  }
}
