# Project API boundary

All environments use the generated Fastify SDK.

## Live data

- [Project creation](../project-creation.ts) reads ownership options and calls
  `/api/v1/project/management/create`. The legacy administrator endpoint has a
  different request contract. Keep form validation in
  [project creation logic](../../logic/agora/project-creation.ts), separate from
  generated wire types. Managing organizations grant administrative rights;
  public credits and contact details do not.
- [Management queries](../project-management-overview.ts) and
  [settings](../project-management-settings.ts) use account-scoped query keys.
  Invalidate affected views after writes. Preserve drafts and resolve uncertain
  writes with reads rather than replaying them.
- [Participant projects](../participant-project-page.ts) and
  [standalone activities](../conversation-page-query.ts) can load public data on
  the first server request. Browser queries handle later navigation. Never use
  an anonymous SSR result as the signed reader's cached response.
- Live reports use [signed export operations](../conversation-exports.ts).
  `canIncludeVotes` controls access to individual votes. Download checks current
  authorization again. A completed status without a `bundle` has no download.
  [Editor Preview](practice/conversation-exports.ts) keeps request history
  in memory for one visit and serves sample files.

## Addresses and persistence

See the [route map](../../../routes/README.md). Manage and participant links
share one project slug ID. Access to Manage is checked independently.
The participant project root accepts a public
slug or `p_<projectSlugId>`; the nested conversation URL requires a public
slug. Standalone activity links do not reveal a parent invitation.

The browser signs private reads and writes with its own UCAN key. Keep
per-user data out of module singletons and server-side fixtures. See the
[client and session rules](../../../../README.md#openapi-client).

## Facilitator Preview

Draft editors pass a participant-visible projection of staged edits to the
isolated `/activity-preview` frame. Practice state belongs to that visit.
Use [the routed draft checks](../../../../tests/draft-practice-preview.test.ts)
to verify that Preview never publishes or saves the draft.
