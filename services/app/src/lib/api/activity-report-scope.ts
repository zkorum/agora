import {
  matchQuery,
  type QueryFilters,
  type QueryKey,
} from "@tanstack/svelte-query";

import type { PublishedActivityRead } from "./published-management-query.js";

export function otherReportFrames({
  queryKey,
  restricted,
}: {
  queryKey: QueryKey;
  restricted: boolean;
}): QueryFilters {
  const [key, conversationSlugId, audience, userId] = queryKey;
  return {
    queryKey:
      restricted && audience === "participant"
        ? [key, conversationSlugId, audience]
        : [key, conversationSlugId, audience, userId],
    predicate: (query) => !matchQuery({ queryKey, exact: true }, query),
  };
}

type PublicRead = Pick<
  PublishedActivityRead,
  "client" | "conversationSlugId" | "locale"
>;

export type ActivityReportScope =
  | (PublicRead & {
      audience: "participant";
      getUserId?: undefined;
      onSessionError?: undefined;
    })
  | (PublishedActivityRead & { audience: "participant" | "management" });

// An unlisted activity can become visible or finish tallying without an
// event. Only an unavailable result without a reason represents a failed read.
export function reportRefetchInterval({
  state: { status, data },
}: {
  state: { status: string; data: { kind: string } | undefined };
}) {
  if (status !== "success" || !data || data.kind === "missing-checkpoint")
    return false;
  if (data.kind === "unavailable" && !("reason" in data)) return false;
  return 15000;
}

// Use the ballot reader (including known guests) for group membership and
// spoken languages. Previews supply their own unsigned scope.
export function participantReportScope({
  session,
  getUserId,
  ...read
}: PublicRead & {
  getUserId: () => string | undefined;
  session: {
    readonly client: PublicRead["client"];
    reportSessionError: (error: unknown) => void;
  };
}): ActivityReportScope {
  if (!getUserId()) return { ...read, audience: "participant" };
  return {
    ...read,
    audience: "participant",
    client: session.client,
    getUserId,
    onSessionError: session.reportSessionError,
  };
}
