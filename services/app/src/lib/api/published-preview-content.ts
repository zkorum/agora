import { queryOptions, skipToken } from "@tanstack/svelte-query";

import type { Locale } from "#lib/paraglide/runtime.js";
import type { StatementIdentity } from "$logic/agora/statement-identity.js";

import { htmlToCountedText } from "../../../../shared/src/richText.js";
import {
  comparisonStatementIdentity,
  readBallot,
} from "./comparison-ballot.js";
import { fetchConversationPage } from "./conversation-page-query.js";
import { apiLanguageHeaders } from "./create-api-client.js";
import type { Client } from "./generated/client/index.js";
import {
  postApiV1OpinionFetchPage,
  postApiV1PrioritizationItemsFetch,
} from "./generated/sdk.gen.js";
import type { PostApiV1OpinionFetchPageResponse } from "./generated/types.gen.js";
import type { VisibilityMethod } from "./results-visibility.js";
import { safeReadRetry } from "./safe-read-retry.js";

interface Statement {
  id: string;
  content: string;
  sourceVersion?: string;
  identity?: StatementIdentity;
}

interface ParticipantContent {
  title: string;
  body: string;
  sourceVersion: string;
  projectTitle?: string;
  statements: Statement[];
  statementsComplete: boolean;
}

async function participantStatements({
  client,
  conversationSlugId,
  locale,
  signal,
  method,
}: {
  client: Client;
  conversationSlugId: string;
  locale: Locale;
  signal: AbortSignal;
  method: VisibilityMethod;
}): Promise<Pick<ParticipantContent, "statements" | "statementsComplete">> {
  if (method === "gathering")
    return { statements: [], statementsComplete: false };
  const options = {
    client,
    headers: apiLanguageHeaders(locale),
    signal,
    throwOnError: true as const,
  };
  if (method === "comparisons") {
    // The anonymous target read supplies the same public bylines as the live
    // reader. Neither its task nor any ballot state belongs in practice.
    const { items } = await readBallot({
      client,
      conversationSlugId,
      locale,
      signal,
    });
    const statements = items.flatMap((item) => {
      const { slugId, displayContent } = item;
      return displayContent.status === "available"
        ? [
            {
              id: slugId,
              content: displayContent.content.content,
              sourceVersion: displayContent.sourceVersion,
              identity: comparisonStatementIdentity(item),
            },
          ]
        : [];
    });
    // A missing translation doesn't mean the item is no longer active.
    return {
      statements,
      statementsComplete: statements.length === items.length,
    };
  }
  if (method === "qv") {
    const { data } = await postApiV1PrioritizationItemsFetch({
      ...options,
      body: { conversationSlugId, lifecycleFilter: "active" },
    });
    const statements = data.items.flatMap(({ slugId, displayContent }) =>
      displayContent.status === "available"
        ? [
            {
              id: slugId,
              content: displayContent.content.content,
              sourceVersion: displayContent.sourceVersion,
            },
          ]
        : [],
    );
    return {
      statements,
      statementsComplete: statements.length === data.items.length,
    };
  }
  const statements: Statement[] = [];
  let cursor: Extract<
    PostApiV1OpinionFetchPageResponse["nextCursor"],
    { kind: "created" }
  > | null = null;
  do {
    const { data }: { data: PostApiV1OpinionFetchPageResponse } =
      await postApiV1OpinionFetchPage({
        ...options,
        body: { conversationSlugId, filter: "new", cursor },
      });
    for (const opinion of data.items) {
      if (opinion.moderation.status === "unmoderated")
        statements.push({
          id: opinion.opinionSlugId,
          content:
            opinion.displayContent.status === "available"
              ? opinion.displayContent.content.content
              : opinion.opinion,
          sourceVersion: opinion.displayContent.sourceVersion,
        });
    }
    if (data.nextCursor !== null && data.nextCursor.kind !== "created")
      throw new Error("Unexpected Mapping opinion cursor");
    cursor = data.nextCursor;
  } while (cursor);
  return { statements, statementsComplete: true };
}

export function publishedPreviewContentOptions({
  client,
  conversationSlugId,
  locale,
  method,
}: {
  client: Client | undefined;
  conversationSlugId: string;
  locale: Locale;
  method: VisibilityMethod;
}) {
  return queryOptions({
    queryKey: ["published-preview-content", conversationSlugId, locale, method],
    gcTime: 0,
    ...safeReadRetry,
    queryFn: client
      ? async ({ signal }): Promise<ParticipantContent | null> => {
          const page = await fetchConversationPage({
            client,
            conversationSlugId,
            locale,
            signal,
          });
          if (page.kind !== "available") return null;
          const { displayContent, projectTitle } = page.conversation;
          return {
            title: displayContent.content.title,
            body: displayContent.content.body ?? "",
            sourceVersion: displayContent.sourceVersion,
            projectTitle,
            ...(await participantStatements({
              client,
              conversationSlugId,
              locale,
              signal,
              method,
            })),
          };
        }
      : skipToken,
  });
}

/** Unchanged text uses the participant's saved translation. Only newly authored
 * text overrides it, and an organizer edit must not revive a now-hidden item. */
export function projectPreviewContent({
  participant,
  baseline,
  staged,
  method,
}: {
  participant: ParticipantContent;
  baseline: {
    title: string;
    body: string;
    sourceVersion: string;
    statements: readonly Statement[];
  };
  staged: {
    title: string;
    description: string;
    statements: readonly Statement[];
  };
  method: VisibilityMethod;
}) {
  const changedTitle = baseline.title !== staged.title;
  const changedBody = baseline.body !== staged.description;
  if (
    (changedTitle || changedBody) &&
    baseline.sourceVersion !== participant.sourceVersion
  )
    return;
  const originals = new Map(baseline.statements.map((row) => [row.id, row]));
  const visible = new Map(participant.statements.map((row) => [row.id, row]));
  const statements = [];
  let statementsComplete = participant.statementsComplete;
  for (const row of staged.statements) {
    const original = originals.get(row.id);
    const current = visible.get(row.id);
    if (original && !current) {
      statementsComplete = false;
      continue;
    }
    if (
      original &&
      current &&
      original.content !== row.content &&
      original.sourceVersion &&
      original.sourceVersion !== current.sourceVersion
    )
      return;
    statements.push({
      id: row.id,
      identity: original ? current?.identity : undefined,
      content:
        original?.content === row.content && current
          ? current.content
          : row.content,
    });
  }
  for (const row of participant.statements) {
    if (!originals.has(row.id))
      statements.push({
        id: row.id,
        content: row.content,
        identity: row.identity,
      });
  }
  return {
    title: changedTitle ? staged.title : participant.title,
    description: changedBody ? staged.description : participant.body,
    statementsComplete,
    statements:
      method === "mapping"
        ? statements.map(({ id, content }) => ({
            id,
            content: htmlToCountedText(content),
          }))
        : statements,
  };
}
