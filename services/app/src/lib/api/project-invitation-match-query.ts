import { hasHttpStatus } from "./api-request-error.js";
import type { Client } from "./generated/client/index.js";
import { postApiV1ConversationProjectMatch } from "./generated/sdk.gen.js";
import type {
  PostApiV1ConversationProjectMatchData,
  PostApiV1ConversationProjectMatchResponse,
} from "./generated/types.gen.js";
import { safeReadRetry } from "./safe-read-retry.js";

type MatchBody = PostApiV1ConversationProjectMatchData["body"];

export function projectInvitationMatchBatch(scope: number, body: MatchBody) {
  const key = ["project-invitation-matches", scope, body];
  return { body, key, fingerprint: JSON.stringify(key) };
}

export function projectInvitationMatchQueryOptions({
  client,
  batch,
}: {
  client: Client | undefined;
  batch: ReturnType<typeof projectInvitationMatchBatch> | undefined;
}) {
  return {
    queryKey: batch?.key ?? ["project-invitation-matches"],
    enabled: client !== undefined && batch !== undefined,
    gcTime: 0,
    ...safeReadRetry,
    async queryFn({ signal }: { signal: AbortSignal }) {
      if (!client || !batch)
        throw new Error("Missing project invitation match inputs");
      let matches: PostApiV1ConversationProjectMatchResponse["matches"] = [];
      try {
        const { conversationSlugIds, projectInvitationAddresses } = batch.body;
        for (let i = 0; i < conversationSlugIds.length; i += 50) {
          const activities = conversationSlugIds.slice(i, i + 50);
          for (let j = 0; j < projectInvitationAddresses.length; j += 50) {
            const invitations = projectInvitationAddresses.slice(j, j + 50);
            const { data } = await postApiV1ConversationProjectMatch({
              client,
              body: {
                conversationSlugIds: activities,
                projectInvitationAddresses: invitations,
              },
              cache: "no-store",
              signal,
              throwOnError: true,
            });
            matches.push(
              ...data.matches.filter(
                (match) =>
                  activities.includes(match.conversationSlugId) &&
                  invitations.includes(match.projectInvitationAddress),
              ),
            );
          }
        }
      } catch (error) {
        // A confirmed denial replaces any previously confirmed matches.
        if (!hasHttpStatus(error, [400, 401, 403, 404, 410])) throw error;
        matches = [];
      }
      return { fingerprint: batch.fingerprint, matches };
    },
  };
}
