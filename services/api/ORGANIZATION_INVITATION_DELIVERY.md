# Organization invitation delivery

Membership and project co-ownership offers share the seven-day
`organizationInvitation` delivery queue, suppression rules and daily limits.
For membership, Svelte checks email
syntax locally and offers an admin-only Reacher check on blur. Fastify checks
again before creating an offer: invalid or disposable addresses are rejected;
inconclusive results, including timeouts, do not prevent issuance. Fastify's
creation response confirms that the offer exists. The invitation email worker
sends it asynchronously. Delivery, rejection, and suppression do not decide
the offer. Deploy the worker and API together after the schema migration.

- `/invitations/[invitationSlugId]` offers a membership role in the sender's organization.
- `/invitations/project-ownership/[invitationSlugId]` offers co-ownership of one
  project. The verified recipient chooses an organization they administer.
  Acceptance creates an ownership grant, never a membership. Removing the
  sending organization from the project invalidates its pending offers.

Only explicit acceptance grants access. Both flows clear the delivery address
and any outstanding lease on resolution.

## Capture an organization invitation email

On a development or staging database, create an invitation from the roster for
a test address. Use its `invitationSlugId` from the create response and run this
from `services/api`:

```bash
NODE_ENV=staging ORGANIZATION_INVITATION_EMAIL_MODE=mock \
  ORGANIZATION_INVITATION_FRONTEND_ORIGIN=https://staging.agoracitizen.app \
  pnpm invitations:capture --invitation='<slugId>' --output /private/path/invitation.json
```

In development, use `NODE_ENV=development`, a trusted HTTPS frontend origin,
and `pnpm dev:invitations:capture`. Both commands run from source. Use the intended
non-production database configuration. The command claims only the specified
due offer, captures the actual email to a new owner-only file, and records the
mock send on that offer. It does not send SMTP or SES email. Use a disposable
test invitation, keep the captured address and link private, and remove the
capture when finished. Exit status `2` means the offer was not captured as a
completed mock send. The API and CLI reject mock configuration on production
startup. Delivery defaults to `disabled` outside production. Production defaults
to `ses` and requires `ORGANIZATION_INVITATION_SES_ACCOUNT_ID` and
`ORGANIZATION_INVITATION_SUPPRESSION_KEY` at startup.

## Production Compose settings

Fastify and the invitation worker use the same [production SES defaults](src/service/organizationInvitationEmailConfig.ts).
[Production Compose](../../scripts/infra/docker-compose-production.yml) passes
overrides to both containers when set.

| `ORGANIZATION_INVITATION_` suffix | Default |
| --- | --- |
| `FRONTEND_ORIGIN` | `https://www.agoracitizen.network` (Svelte invitation review) |
| `SES_REGION` | `eu-west-1` (Ireland) |
| `SES_FROM_ADDRESS` | `noreply@invites.agoracitizen.network` |
| `SES_CONFIGURATION_SET` | `organization-invitations` |
| `SNS_TOPIC_ARN` | `arn:aws:sns:<region>:<account-id>:organization-invitations` from the resolved SES region and account |

Supply these three values through the deployment environment:

| Variable | Value to supply |
| --- | --- |
| `ORGANIZATION_INVITATION_SUPPRESSION_KEY` | Generate once with `openssl rand -hex 32`, separately from the deletion signing key. Both processes require it at startup. |
| `ORGANIZATION_INVITATION_SES_ACCOUNT_ID` | 12-digit AWS account ID, including any leading zeros |
| `ORGANIZATION_INVITATION_CONTROL_DIR` | Existing host directory for the optional `pause` file |

Compose derives the `agora-organization-invitations` role ARN and the
Conversation Email Updates SNS topic ARN from that account ID. Override
`ORGANIZATION_INVITATION_AWS_ROLE_ARN` for a different role name or path, or
`CONVERSATION_EMAIL_UPDATE_EXPECTED_SNS_TOPIC_ARN` for a different Updates topic.

Use Docker Compose 2.23.1 or later for inline `configs.content`. Only the
invitation worker gets the generated `organization-invitations` AWS profile.
The standard AWS SDK uses the EC2 instance role to call STS `AssumeRole` and
refreshes the temporary sender credentials. No separate token directory,
OIDC issuer or static keys are needed. The worker checks the resolved AWS
account before signing mail; a missing or different account pauses delivery.
An account check cannot distinguish two roles in the same account. Keep
`AWS_EC2_METADATA_DISABLED=true` on the invitation worker: the Node SDK can
still use the profile's explicit `Ec2InstanceMetadata` source for STS, but
cannot fall back to signing directly as the host if the profile is missing.

With the complete production environment, run from the repository root:

```sh
docker compose -f scripts/infra/docker-compose-production.yml config --quiet
```

This checks Compose configuration, not AWS readiness. Preserve the live
Email Updates settings in the deployment override: the checked-in template
disables Updates in both the API and its worker.

## AWS and deployment

1. Use the existing OTP and Email Updates account in `eu-west-1`. Check SES
   production access and sending status there. A new domain identity in that
   account and region does not require another production access request.
   Quotas, reputation enforcement and account pauses are shared. Monitor
   bounce and complaint rates and reserve daily and per-second capacity for OTP.
   The API and invitation worker check that the SNS topics and SES
   configuration sets are distinct. If your Updates resources differ from
   the Compose defaults, set `CONVERSATION_EMAIL_UPDATE_EXPECTED_SNS_TOPIC_ARN`
   and `CONVERSATION_EMAIL_UPDATE_SES_CONFIGURATION_SET` in the Compose
   environment so all services use the same values. A service-only override
   won't propagate to the other containers.
   A separate account is also supported: use its account ID, role, identity,
   configuration set and topic together, and verify production access there.
2. Verify the exact SES domain identity used by the sender (by default
   `invites.agoracitizen.network`). Set up Easy DKIM, a separate custom MAIL FROM
   subdomain such as `bounce.invites.agoracitizen.network` with SES's published MX and
   SPF records, and aligned DMARC. Choose **Reject message** on custom MAIL FROM
   MX failure. Create `organization-invitations` and set it as the default
   configuration set on the invitation identity only. For the shared account,
   override suppression on this configuration set to **Enabled → Bounces only**,
   as in the Email Updates pilot.
   This keeps invitation complaints out of the shared SES suppression list;
   the application suppresses further invitations on complaints. Leave the OTP,
   Updates and account defaults intact. With a dedicated account, enable both
   **Bounces and Complaints** there. Do not configure identity-level feedback
   or delegated cross-account senders.
3. Configure the invitation SES configuration set to publish **Send, Delivery,
   Bounce, Complaint, DeliveryDelay, Reject, and Rendering Failure** to the
   dedicated same-region SNS standard topic. Allow `sns:Publish` only to
   `ses.amazonaws.com` with `aws:SourceAccount` equal to the invitation account
   and `aws:SourceArn` equal to
   `arn:aws:ses:<region>:<account>:configuration-set/<name>`. Send signed SNS
   HTTPS notifications to the **Fastify API origin** (`VITE_API_ORIGIN` in
   the Svelte deployment), not the site that renders invitation links.
    Subscribe `https://www.agoracitizen.app/api/v1/webhook/organization-invitation/sns`, with raw
   message delivery off, signature version 2, and a subscription dead-letter
   queue. Restrict queue access to the invitation topic and alert on failed
   notifications/DLQ backlog. Create the HTTPS subscription once the new
   Fastify webhook is reachable (step 5).
4. Create an invitation-only sender role in the SES account. Use the same
   AssumeRole setup whether the EC2 host is in that account or a different one:
   - In the host account, give the existing EC2 instance role `sts:AssumeRole`
     on **only** the invitation sender role ARN for this integration. Ensure
     the host role's own SES permissions exclude the invitation identity.
   - In the SES account, make that sender role trust the exact EC2
     IAM role ARN (not the instance profile ARN) for `sts:AssumeRole`.
     Any workload with the shared instance credentials can assume this role.
     The profile selects it only for invitations; it does not isolate containers.
   - Grant only `ses:SendEmail` on the two resources used by the worker:
     `arn:aws:ses:<region>:<account>:identity/<invitation-domain>` and
     `arn:aws:ses:<region>:<account>:configuration-set/<name>`. Require
     `ses:FromAddress` to equal the configured mailbox. Use a separate operator
     role to provision identities, configuration sets, topic policy, quotas and
     suppression.
   - Verify the worker container can reach EC2 instance metadata (IMDSv2)
     and regional STS. With the worker's profile, `aws sts get-caller-identity`
     must report the configured account and assumed sender role. Running it
     with the host's default profile only verifies the source role.
5. Apply the migrations, supply the [production Compose settings](#production-compose-settings)
   and create `pause` in `ORGANIZATION_INVITATION_CONTROL_DIR`. Launch the API
   and invitation worker from the same API release image. The API validates
   local SES/SNS settings even while dispatch is paused. Subscribe the webhook
   from step 3 and verify SNS reports it as confirmed. Check access, DNS and
   sender policy before removing `pause` for the release rehearsal.

## Failure handling and pause

- Place a file named `pause` in the mounted control directory to stop new
  sends without restarting the API or worker. Remove it to resume, or leave
  `ORGANIZATION_INVITATION_EMAIL_KILL_SWITCH=true` in the worker environment
  for a startup pause. Change that environment setting by recreating only the
  worker. Requests already passed to SES cannot be recalled. The worker keeps
  applying feedback and expiring offers while paused. For an AWS-side pause,
  disable sending on the **`organization-invitations` configuration set**.
  Pausing the entire account would also stop OTP and Updates.
- The worker sends at most one attempt per second per process. Throttling is
  retried with jittered backoff and at most five attempts per offer before
  expiry. A lost or ambiguous AWS response waits 30 minutes for tagged
  feedback; if retried, a duplicate message may link to the same single-use
  offer. SES-accepted mail isn't retried in response to a delivery delay or
  mailbox failure after SES accepted responsibility. Definitive message
  rejection stops that delivery. Configuration, access denial, or sending
  suspension pauses further dispatch for five minutes and logs an operator
  alert without consuming the invitation's attempt budget.
- Permanent bounce and complaint events suppress later invitation mail to the
  same normalized address across organizations. The stored key is an HMAC;
  no raw SES payload or recipient address goes into the feedback history.
  Attempt digests are scrubbed after 30 days once queued feedback has been
  processed. For authenticated late feedback on a known attempt, Fastify
  derives the digest from the single original recipient in the signed event.
  If the recipient details disagree with each other or the retained attempt
  digest, the webhook rejects the event without suppressing an address.
  The worker clears the temporary feedback digest in the same transaction as
  recording suppression. SES suppression is shared across the account and
  region; a hard bounce may affect OTP and Updates for that address too.
  Keep the suppression key stable;
  rotating it without reconciliation would lose the application's address
  match. Only a documented operator review may remove a suppression, and the
  review must cover both the application record and any shared SES entry.

## Release rehearsal

Use controlled accounts and addresses and a listening Fastify deployment.

1. From Svelte Members issue one invitation and receive the real SES email.
   Confirm the worker applied signed feedback for its tagged attempt. In a
   signed-out browser open the delivered link; sign in and review it. Verify
   that opening and sign-in alone grant nothing.
2. Pause with the worker control file. Issue a second offer and show it
   remains pending without a new SES send. During the **same window** request,
   receive and redeem a real email OTP; then send an authorized Updates test
   and final message to a controlled recipient and confirm its own SNS
   feedback. This requires an explicitly enabled Updates rehearsal; the
   checked-in production Compose defaults keep Updates off. To rehearse the
   AWS-side pause, disable only the invitation configuration set, remove the
   worker pause file and verify that OTP and Updates still send. Re-enable the
   configuration set and allow for the worker's five-minute retry delay.
3. Resume and receive the original second invitation. Exercise permanent
   bounce and complaint with SES mailbox simulator addresses, and confirm the
   next invitation to a suppressed address is blocked. Use local tests for
   an ambiguous send and duplicate/out-of-order notifications; record those
   as simulations, separately from actual mailbox delivery and SNS feedback.
