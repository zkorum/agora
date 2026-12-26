# Production logging and incident response

Use the CloudWatch Logs Insights **Logs** query language in `eu-west-1`, group
`agora-prod-docker` in the example. Start with a narrow UTC window around the
incident. Check `@logStream` first: API, invitation sender and Gathering → Mapping
share an image but have different runtime settings and permissions. The live EC2
Compose file is maintained separately. See [configuration](CONFIGURATION.md)
and [manual releases](CONFIGURATION.md#manual-releases).

## What changed and why

| Path | Failure previously hard to diagnose | Evidence to use |
|---|---|---|
| API, invitation sender, Gathering → Mapping | Unknown provider messages were suppressed; wrappers or result enums lost causes | `err`, `err.causes.0` through `.3`, route template, `reqId`, `service`, `event`, `gatheringToPolis` |
| Conversation Email Updates | SES exception became a retry result; accepted sends were easy to confuse with delivery | `error.diagnostics.error`, `attemptNumber`, `retryDecision`, `tick_summary`, `sns_batch`, `lease_recovery` |
| Secrets Manager, PostgreSQL, Valkey | Missing bootstrap exception, connection vs readiness unclear | `GetSecretValue`, `Connect`, role, SQLSTATE, retries, `queue_recovered`, `server_ready` |
| S3, exports, cleanup | Generic validation, upload and deletion errors | Operation, storage purpose where unambiguous, export attempt and committed outcome, deletion failure count |
| Python analysis, retries, translation, import, scoring and credit voting | Exception text could contain SQL, provider data or content; type alone hid causes | Single-line `category=`, `dependency=`, `operation=`, `sqlstate=`, `frames=`, `cause=`, worker phase, retries and recovery |
| Process lifecycle | Raw startup exceptions or an unexplained exit | `process_failed`, `configurationArea`, `failureOrigin`, `worker_failed`, `forced_shutdown`, container status and restart count |

### OTP example

Before, the useful part of a production record could be as little as:

```json
{"err":{"type":"AccessDeniedException","statusCode":403,"message":"Error details omitted"}}
```

After, a synthetic failure through Fastify can look like this (abridged):

```json
{"service":"api","level":50,"reqId":"req-52","err":{"statusCode":500,"causes":[{"type":"AccessDeniedException","awsCode":"AccessDeniedException","message":"AWS denied ses:SendRawEmail","category":"authorization","statusCode":403,"dependency":"ses","operation":"SendEmail","contentMode":"raw","purpose":"otp","region":"eu-west-1","deniedAction":"ses:SendRawEmail","deniedResource":"identity","sdkAttempts":1}]}}
```

The outer 500 is the sanitized API error. The nested 403 is from AWS. Nodemailer
uses **SESv2 `SendEmail` with raw MIME** for OTP and budget mail. In the reported
incident a narrowly scoped `ses:SendRawEmail` grant restored OTP sending.
Invitation and Conversation Email Updates send `Simple` content. Neither command
name nor content mode proves which action was denied. A generic 403 produces no
action. A missing field is not evidence a permission is present.

1. Check the failing stream, purpose, region, UTC time and `awsRequestId` if
   available. Correlate the API request using `reqId` within the same process
   and time window. Look for nested credential resolution or `sts:AssumeRole`
   failures **before** changing SES policy.
2. In the authorized AWS account check the actual workload role, trust policy,
   session policies, permissions boundary, SCPs, resource policies and explicit
   denies. Use IAM policy simulation and CloudTrail where the operation is
   recorded and the relevant event collection is enabled. Compare the verified
   identity and configuration set in that region; check sandbox, suppression,
   sending pause, quotas and throttling. Scope any necessary change to the
   correct sender and resources. Do not grant wildcard send access as a probe.
3. Confirm recovery with an approved synthetic mailbox. `email_accepted`,
   `deliveryOutcome=accepted` or `recipientProviderAccepted` means SES accepted
   the request. Only delivery feedback establishes delivery to the receiving
   mail server. A timeout or `unknown` can follow acceptance: reconcile before
   any manual resend. OTP has no per-message delivery confirmation here.

## Logs Insights recipes

**AWS failures, including nested credential failures.** The first query searches
all cause depths and Python lines without printing the underlying record. The
second gives the common JSON locations; inspect deeper causes if needed.

```text
fields @timestamp, @logStream, reqId, event
| filter @message like /deniedAction|AccessDenied|CredentialsProviderError|ExpiredToken|SignatureDoesNotMatch|NoCredentialsError|AssumeRole/
| sort @timestamp desc
| limit 100
```

```text
fields @timestamp, @logStream, reqId, event,
  coalesce(err.causes.0.deniedAction,err.deniedAction,error.diagnostics.error.deniedAction) as denied,
  coalesce(err.causes.0.operation,err.operation,error.diagnostics.error.operation) as op,
  coalesce(err.causes.0.purpose,err.purpose,error.diagnostics.error.purpose) as purposeName,
  coalesce(err.causes.0.awsRequestId,err.awsRequestId,error.diagnostics.error.awsRequestId) as awsId,
  coalesce(err.causes.0.statusCode,err.statusCode,error.diagnostics.error.statusCode) as status
| filter ispresent(denied) or ispresent(op)
| sort @timestamp desc
| limit 100
```

**API and worker dependency failures.** Expand a bucket by timestamp and
`reqId`. For Google, inspect `grpcCode`; for Twilio, `twilioCode`. A Turnstile
transport or protocol failure is different from an ordinary unsuccessful check.
Reacher failures can fall back without causing HTTP 5xx.

```text
fields coalesce(err.causes.0.dependency,err.dependency,dependency,error.diagnostics.error.dependency) as dep,
  coalesce(err.causes.0.category,err.category,error.diagnostics.error.category,error.category) as failure,
  coalesce(err.causes.0.code,err.code,error.code) as reason
| filter level >= 40 and (ispresent(dep) or ispresent(failure))
| stats count(*) as records by bin(5m), @logStream, dep, failure, reason
```

**Sending, retries and feedback.** Count acceptance only on `tick_summary`
and feedback only on `sns_batch`; do not sum the same counters across events.
Feedback may be delayed, duplicated, unmatched or for test mail, so these are
processing counts, not a delivery rate or a count of unique recipients.

```text
filter @logStream = "conversation-email-update-worker" and event in ["tick_summary","sns_batch"]
| stats sum(counts.recipientProviderAccepted) as accepted, sum(counts.snsDelivered) as delivered,
    sum(counts.snsBounced) as bounced, sum(counts.snsComplaints) as complaints,
    sum(counts.snsDelayed) as delayed, sum(counts.snsRejected) as rejected,
    sum(counts.snsDeadLetter) as deadLetters, sum(counts.snsRetryWait) as retries,
    sum(counts.snsLeaseLost) as lost by bin(15m), event
```

```text
fields @timestamp, @logStream, event, outcome, deliveryOutcome, pauseReason, sendingEnabled,
  killSwitch, attemptNumber, retryDecision, retryDelayMs, error.code, err.awsCode, msg
| filter event in ["recipient_provider_outcome","recipient_finalization_failed","invitation_dispatch","sns_item_failed","worker_started","kill_switch_applied","materialization_failed","lease_recovery","feedback_applied","sns_confirmed"] or ispresent(pauseReason)
| sort @timestamp desc
| limit 100
```

If acceptance continues without feedback, check SES configuration-set event
destinations, SNS subscription confirmation, topic policy, notification failures
and the API webhook route's HTTP status. `VerifySignature`, `ConfirmSubscription`
and `IngestNotification` distinguish verification, HTTP confirmation and inbox
processing failures. Check certificate fetch connectivity and the configured
topic/region. Never paste subscription URLs, tokens or SNS bodies into logs.
Check the inbox for retry/dead-letter accumulation and worker liveness before
replaying anything. Invitation `feedback_applied` is a batch count, not proof of
delivery. Inspect `pauseReason` for kill switch, file or provider backoff.

**Queue pressure and Python retries.** Import and scoring sample nonempty depth
and recovery to zero about once per minute while their loops run. Import is
at-most-once; check stale imports and completion processing, not just list depth.
Scoring weight is not enqueue time. Math reports lag on popped work. Suspended
or dead workers cannot sample themselves.

```text
filter @logStream in ["import-worker","scoring-worker","math-updater"]
| parse @message /(?:queue_depth|depth_after)=(?<depth>[0-9]+)/
| filter ispresent(depth)
| stats max(depth) as peak by bin(5m), @logStream
```

```text
fields @timestamp, @logStream
| filter @message like /poll_failed|poll_recovered|queue_lag_ms|lease lost|Lease renewal failed|outcome=exhausted|retrying=|Database polling recovered|category=/
| parse @message /category=(?<failure>[a-z_]+)/
| parse @message /sqlstate=(?<state>[0-9A-Z]{5})/
| parse @message /operation=(?<op>[a-zA-Z_]+)/
| parse @message /attempt=(?<attempt>[0-9]+)/
| sort @timestamp desc
| limit 100
```

**Startup, restart and shutdown.** `server_ready` means the listener is up;
signed requests can still be paused waiting for Valkey. Check primary and
replica readiness separately. `worker_heartbeat` is an idle signal; busy Email
Updates workers emit `tick_summary` instead.

```text
fields @timestamp, @logStream, event, configurationArea, failureOrigin, reason, role, retryDelayMs, msg
| filter event in ["server_ready","server_start_failed","server_stopping","server_stopped","server_shutdown_failed","process_failed","worker_failed","forced_shutdown","worker_started","worker_stopped","queue_recovered","cleanup_failed","log_sanitization_failed"] or @message like /worker crashed|Worker crashed|event=worker_failed|connection verified|Signed requests paused/
| sort @timestamp desc
| limit 100
```

## EC2 and RDS alarms

From `scripts/infra` on a workstation, generate a CloudFormation template with
Python 3. The generator uses only the standard library and makes no AWS calls.

```sh
python3 monitoring.py > "$HOME/agora-monitoring.json"
uvx cfn-lint -r eu-west-1 -t "$HOME/agora-monitoring.json"
```

Upload the JSON to CloudFormation in the deployment region. Use a dedicated
stack and review a change set before execution. Supply the primary and replica
DB instance identifiers, an existing same-region SNS topic ARN, and the exact
`CWAgent` dimensions of `disk_used_percent` for `/` (`RootDevice` is the
agent's `device`, not the EC2 attachment name). Refresh these parameters
after host replacement. The agent must also publish `mem_used_percent` with
just `InstanceId` once a minute.

Leave `Notifications=off` initially. The alarms incur CloudWatch charges even
with actions disabled. Check every metric graph, missing-data alarms and
existing alarm states before activation. A sustained absence of memory samples
counts as a monitoring failure; CloudWatch may use older points during gaps.
Verify SNS delivery and publishing permissions for CloudWatch and RDS.
Update the stack with `Notifications=on` to enable alarm and recovery actions
and create the RDS event subscription. Existing alarm states may not generate
a notification until they change. Check the subscription is active and test
delivery before retiring overlapping alarms. To silence this stack, update
back to `off`; this also removes its event subscription.

## Manual setup and alerting

The infrastructure stack leaves application logging, metric filters and
notification topic policies to the operator.

1. Pre-create the log group, set an approved retention period (for example 14
   days), restrict read/export access and configure encryption. The **Docker
   daemon** needs `logs:CreateLogStream` and `logs:PutLogEvents` on the intended
   group streams. Do not add these to individual mail sender roles just to
   enable `awslogs`. Verify network access to regional CloudWatch Logs. Use
   unique streams per instance/replica if scaling beyond one host.
2. Merge the logging block into the protected host configuration. Validate with
   `docker compose -f docker-compose-production.yml config --quiet`. Rebuild the
   API image (also invitation and Gathering → Mapping), Conversation Email
   Updates, math-updater, both description retry workers, content translation,
   import, export, scoring and credit voting. Refresh the separate deletion job
   image before its next authorized use. Recreate containers to apply a driver
   change. Verify stream arrival and Docker daemon errors; startup can fail if
   the driver cannot initialize. Keep production at INFO, query logging off.
3. On EC2 use `docker compose -f docker-compose-production.yml ps -a` and
   `docker inspect --format '{{.State.Status}} {{.State.ExitCode}} {{.State.OOMKilled}} {{.RestartCount}} {{.HostConfig.LogConfig.Type}}' agora_api`.
   Do not dump environment or full inspect output. Local `docker logs` depends
   on daemon read support/cache. A SIGKILL, OOM, import/loader crash or logging
   outage may leave no final application record.
4. Create metric filters or scheduled queries, alarm actions and a tested
   notification channel manually. Start with these thresholds and tune to real
   traffic. Metric filters count **records**; use numeric field extraction for
   batch totals. Avoid request, user, job, AWS request or attempt IDs as dimensions.

| Signal | Suggested starting point |
|---|---|
| Explicit IAM denial, credential resolution, fatal startup, forced exit, sanitization failure | Any occurrence in 5 min. Example JSON filter: `{ ($.event = "process_failed") || ($.event = "server_start_failed") || ($.event = "forced_shutdown") }`. Include nested causes and Python separately. |
| API availability | External health and signed-request canary; sustained 5xx >1% with a traffic floor for 5 min; alert separately on repeated DB/Valkey connection failures or replay protection paused. |
| Mail | Any dead letter or exhausted retry; investigate repeated ambiguous sends, lease recovery or provider blocks. Track SES sends, rejects, delivery, reputation bounce/complaint rates and SNS `NumberOfNotificationsFailed` by topic. Alert on sustained sends with no expected feedback after a grace period, not an idle mailbox. |
| Worker progress | Monitor process/container restarts, OOM and last successful work independently. Alert on missing idle **and** activity signals for several configured heartbeat intervals. Use missing-data alarms only where a periodic signal is expected. |
| Backlog | Three rising 5-minute windows or oldest due work beyond the service objective. Add an independent read-only collector for durable pending/oldest due age, expired leases, inbox retries and dead letters. CloudWatch does not infer these gauges from logs. |

Logs contain selected pseudonymous identifiers. Use the [projection guide](../../services/shared-backend/LOGGING.md)
when adding context. Third-party containers, proxy access logs, SDK/native
stderr and historical records require separate review. Never turn on raw SDK,
HTTP payload, SQL parameter or prompt logging to fill a diagnostic gap.
