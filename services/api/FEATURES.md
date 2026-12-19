# API feature behavior

## Realtime delivery

`GET /api/v1/realtime/stream` resumes from `Last-Event-ID`. The
[stream writer](src/service/realtimeSSEWriter.ts) holds live events during
replay and drops duplicate delivery IDs. Before releasing personal events,
the API rechecks the signed reader's access on the primary. Individual vote
counts are only eligible for immediate live delivery under the current
visibility policy. Replay and delayed writes retain the aggregates and omit
the breakdown.

A connection can queue up to 1,024 events or 1 MiB of payloads. Overflow
discards the backlog and tries to send `resync_required` before closing.
A write that stalls for 10 seconds also closes the stream. After a gap without
a usable cursor, discard potentially stale reports and read current state.

## Activity save receipts

Each activity save uses one client-generated `saveId` for the entire batch.
After a lost reply, both outcome endpoints check current access and match
the user, resource and `saveId` on the primary:

- `conversation/draft/save/outcome` returns the [original saved revision](tests/conversationDraft.test.ts)
  even after a later edit. [Draft saves](src/service/conversationDraft.ts)
  commit the receipt and revision together. Reusing a `saveId` causes a conflict.
- `conversation/management/activity/outcome` reports whether the
  [published activity save](src/service/publishedActivitySave.ts) has a receipt.

`saved: false` means no matching receipt was visible at read time. The
original request may still be in flight. [Check again](../app/README.md#recovering-uncertain-writes)
without resubmitting.

## Feature access

Surveys, opinion-group variants, dynamic translation and Conversation Email
Updates use ordinary authorization and feature settings. Entitlement records
are administrative history. Apply the [migrations and backfills](database/flyway/README.md)
and replace the email, analysis and content translation workers before
enabling the new API. Old email workers cannot authorize new
reviews with a null historical entitlement reference.

Historical Analysis results expose the group counts that were actually
generated. Missing counts remain unavailable at those checkpoints. Normal
recalculation of live activities generates new variants; no rollout refresh
is required.

## Moderation

Svelte moderation requires the project's `conversation_moderate` capability.
`/conversation/management/moderation/feed` includes published contributions,
pre-publication decisions and the overlapping Reported filter. QV supports
report review, dismissal and lifting inherited project restrictions. Site
roles do not confer project access.

Apply V0136 before deploying the API and account deletion worker. Under
`/conversation/management/moderation/participant`, `preview` resolves the
author from a published contribution. `apply` rechecks the preview revision
and can move previous contributions, restrict future participation, or both.
Confirm uncertain `apply` and `lift` writes with `outcome` and the original
decision UUID. A lift leaves previous moderation decisions in place.

Signed activity reads return the viewer's effective `participationRestriction`.
The API checks it again on submission, including edits and submissions for
approval. A blocked attempt creates no review or history entry. Facilitator
moves appear in Moderation History subject to the activity's visibility
rules. Only Agora site moderators can hide contributions.

### Abuse reporting

Drain legacy report writers and readers before the coordinated upgrade. V0129 imports historical reports and opens private site reviews.
Roll out the [managed image cleanup job](../deletion-worker/README.md#private-reporting-evidence)
before enabling intake so it respects retained evidence. Historical reports
stay private to Agora. Legacy Vue create operations use the same intake as
Svelte; the legacy fetch operations and report viewer are retired.

`/abuse-report/submit` requires a registered, logged-in account. Confirm a
lost response with `/abuse-report/outcome` using the original submission
reference. `/mine` and `/read` return only the reporter's own receipts.
Original evidence is server-resolved; `reportedDisplay` is untrusted context
from the client. Never render evidence as trusted HTML.

Only contribution reports get a facilitator review. Its separate UUID,
reason, explanation, source version and local status are the entire detail
projection. Dismissal addresses the exact open UUIDs reviewed; confirm it
with `/conversation/management/moderation/reports/outcome`. Agora review
and holds are independent. Site staff tooling is outside this API.

## MaxDiff GitHub Connector

The MaxDiff/BWS GitHub connector uses `GITHUB_ACCESS_TOKEN` for issue preview and sync requests.

Production tokens must be GitHub fine-grained personal access tokens with these constraints:

- Repository access: only `zkorum/agora`
- Permissions: read-only `Issues` and read-only `Metadata`
- No write permissions
- No access to other repositories

`GITHUB_WEBHOOK_SECRET` and `GITHUB_ACCESS_TOKEN` must either both be set or both be unset. Configure production values as deployment secrets, not in committed files.

Connector usage is additionally gated by `IS_MAXDIFF_GITHUB_ORG_ONLY`, `MAXDIFF_GITHUB_ALLOWED_ORGS`, and `MAXDIFF_GITHUB_ALLOWED_USERS`; these control which Agora users or organizations may use the connector, not which GitHub repositories the token can access.

## Reader-requested translations

Staging and production reject unreadable Google Cloud credentials when configured.

Svelte Analysis uses the route's `Accept-Language` and the signed reader's
spoken languages. For the shared Mapping reads (`fetch-page`, `next-unanswered`
and `fetch-by-slug-id-list`), `X-Agora-Display-Language-Source: request`
selects this same behavior. Without it, signed reads use the saved display
language as before.

The first signed request has no token. Only HTTP 428 means the reader needs
a fresh `content_translation` token. Render the Managed widget and sign
a new request with `x-turnstile-token`. After
an uncertain response, read the content again instead of replaying the request
or token.

Existing translations and pending/running work need no verification. Reading
or requesting a translation does not create a guest. Publication and automatic
opinion-group descriptions do not use this challenge.

`/participant/translation/request` allows 60 requests per minute per IP on
each API instance, including challenge follow-ups. Admission for new work
has a separate shared limit of 20 per minute per requester. Concurrent
readers can each spend quota before their requests converge on the same
revision and language. Honor `Retry-After` on 429 and wait for a new user
action. The [worker](../content-translation-worker/README.md) also scans
PostgreSQL, so a failed Valkey wakeup after a committed edit only delays work.

## Project survey translations

Project surveys start empty on the first upgrade from V0118.2. Survey and
language settings changes schedule translation of current question wording
for the project's languages and eligible activity overrides. Each page
checks its own language policy before displaying a translation.
