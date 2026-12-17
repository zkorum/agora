import type { PublishedActivityRead } from "./published-management-query.js";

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
