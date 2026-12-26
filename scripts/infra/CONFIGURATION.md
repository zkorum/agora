# Compose deployment

## Host directory

Keep [Compose](docker-compose-production.yml) and [the release helper](update-agora.sh)
from the same revision in a stable directory outside the checkout. Preserve the
Compose project name, mounted files, credentials and signing keys across releases.
Keep `.env` private (`0600`). PostgreSQL and Valkey run separately.

[compose.env.example](compose.env.example) contains synthetic values for validation
only. From `scripts/infra` with Docker Compose 2.23.1 or later:

```sh
docker compose --env-file compose.env.example -f docker-compose-production.yml config --quiet
```

For a new deployment, generate separate invitation suppression and organization
deletion keys with `openssl rand -hex 32`. See [storage](../../services/api/STORAGE.md),
[invitation delivery](../../services/api/ORGANIZATION_INVITATION_DELIVERY.md)
and [logging](OBSERVABILITY.md) for external setup.

## SSH access on Amazon Linux 2023

Use [00-agora-security.conf](00-agora-security.conf) only on hosts with a
working persistent `ec2-user` key and tested Session Manager sudo access.
It disables direct root SSH and EC2 Instance Connect key lookup. Keep both
sessions open. Copy the file to the host directory and confirm the destination
does not already exist before installing:

```sh
sudo install -o root -g root -m 0600 00-agora-security.conf /etc/ssh/sshd_config.d/00-agora-security.conf
sudo sshd -t
sudo sshd -T | grep -E '^(permitrootlogin|authorizedkeyscommand|pubkeyauthentication|passwordauthentication|kbdinteractiveauthentication) '
```

Check all five values against the file before running `sudo systemctl reload sshd`.
From a fresh local terminal, use `ssh -S none ec2-user@HOST` with your usual
host and identity options to force a new connection. Verify `sudo whoami`
returns `root`. If validation or login fails, use Session Manager to move the
new file out of `sshd_config.d`, then run `sudo sshd -t && sudo systemctl reload sshd`.

## Production Nginx

The checked-in [virtual host](vhosts/nginx.conf) is for staging. Preserve
production certificates and renewal jobs. Forward `/api/` without redirects,
disable buffering for `/api/v1/realtime/stream` and allow [document uploads](../../services/api/STORAGE.md#project-document-storage).
Overwrite untrusted forwarding headers and exclude token-bearing links from
access logs. Run `docker exec agora_nginx nginx -t` before reloading.

### Planned maintenance

Copy [maintenance/](maintenance/) to `vhosts/maintenance/` in the host
directory, without an `enabled` file. Back up the production virtual host
outside `vhosts/`. Check the allowed origins against the API configuration.
In the production virtual host file, add these includes in the indicated
contexts (both HTTP includes belong outside all server blocks):

| Context | Directive |
| --- | --- |
| HTTP | `include /etc/nginx/conf.d/maintenance/origins.conf;` |
| HTTPS server proxying the API | `include /etc/nginx/conf.d/maintenance/server.inc;` |
| Start of each API, integration and exact stream location | `include /etc/nginx/conf.d/maintenance/api.inc;` |
| HTTP, Vue only | `include /etc/nginx/conf.d/maintenance/vue/requests.inc;` |
| Start of the Vue `location /` only | `include /etc/nginx/conf.d/maintenance/vue/fallback.inc;` |

Keep redirects and ACME challenges unchanged. Check for conflicting `error_page`
directives and inherited security headers. Test with `docker exec agora_nginx nginx -t`
before `docker exec agora_nginx nginx -s reload`. Verify `GET /api/maintenance`
returns 204 with `X-Agora-Maintenance: off`. To undo installation, restore the
previous virtual host, test and reload.

From the host directory, `touch vhosts/maintenance/enabled` pauses API access.
Verify an API request returns 503 with `X-Agora-Maintenance: on` and
`Retry-After: 30`. Keep Vue running until its replacement. New visits still
load Vue. Only an HTML GET that encounters an Nginx gateway failure (502 or
504) during maintenance receives the static 503 page. It retries the original
page when Vue serves `HEAD /index.html` again, even if the API is still paused.
Existing streams and in-flight requests may continue;
drain them and stop writers before [database upgrades](../../services/api/database/flyway/README.md).
Keep Nginx running and use [staged releases](#image-versions). The helper
blocks whole-stack updates and `apply` commands targeting Nginx while the
flag exists. It also defers automatic reloads.
Once both API and Vue are running, run `./update-agora.sh reload` to check
both upstreams, test Nginx and request a graceful reload to refresh DNS.
Verify the reload in the Nginx logs before reopening.

Only then run `rm vhosts/maintenance/enabled` and verify the public API and
both clients. The flag controls the status endpoint independently of upstream
health. Updated clients detect maintenance on a marked response and check
every 30 seconds until explicitly cleared. Tabs running older builds retain
their existing error handling. Open workspaces keep their current page and
local Retry controls. SvelteKit
offers an optional refresh when it detects a different build. Check API
compatibility with open tabs before releasing; users may defer refreshing.

#### Retiring Vue

When the last Vue routes have moved, remove both `maintenance/vue/` includes
and replace the `app` proxy in the production virtual host. Test and reload
Nginx before retiring the container. Remove the `maintenance/vue/` directory,
Compose `app` service, and its image pin, probe and reload conditions in
`update-agora.sh` and tests. Preserve the assets volume for rollback. Keep
the API maintenance includes, flag, API probe and Netlify hook.

### Renew TLS certificates

On the EC2 host, keep [renew-cert.sh](renew-cert.sh) executable at
`/home/ec2-user/renew-cert.sh` for `certbotrenew.service`. Keep the daily
`certbotrenew.timer` enabled. Each domain must serve HTTP challenges from
`certbot/www` and Nginx must mount `certbot/conf` including the archive.

Keep the script's hostname-to-Certbot-name map in sync with the TLS virtual
hosts served on local port 443. The script uses Bash 4+, OpenSSL and `timeout`
to compare each served leaf certificate with its file after every renewal
check. A mismatch triggers `nginx -t`, a graceful reload and verification,
even if another renewal failed. A failed renewal still fails the service.
Check `sudo journalctl -u certbotrenew.service`, correct any errors and rerun
`sudo systemctl start certbotrenew.service`. Compare the public
certificate with the renewed file after reload (replace the hostname and
Certbot certificate name as needed):

```sh
openssl s_client -connect www.agoracitizen.app:443 -servername www.agoracitizen.app </dev/null |
  openssl x509 -noout -serial -dates
sudo openssl x509 -in /home/ec2-user/certbot/conf/live/www.agoracitizen.app/fullchain.pem -noout -serial -dates
```

### Rotate Nginx logs on Amazon Linux 2023

Copy [agora-nginx.logrotate](agora-nginx.logrotate) to the host directory.
The rule uses the existing daily timer and the `/var/log/nginx` directory
mounted by Compose. From that directory, confirm the timer is active, the
container is running and no other rule covers these files:

```sh
systemctl is-active logrotate.timer
sudo docker inspect -f '{{.State.Running}}' agora_nginx
sudo logrotate --debug /etc/logrotate.conf
df -h /var/log/nginx
```

Install the rule once. Stop on any error. The debug run previews rotation
without changing logs or state. Confirm no unprivileged log reader needs
access before restricting the existing files; renaming preserves their modes.
Force only this rule, once, during low traffic:

```sh
sudo install -o root -g root -m 0644 agora-nginx.logrotate /etc/logrotate.d/agora-nginx
sudo logrotate --debug --force /etc/logrotate.d/agora-nginx
sudo chmod 0640 /var/log/nginx/*.log
sudo logrotate --verbose --force /etc/logrotate.d/agora-nginx
sudo ls -li /var/log/nginx
```

`USR1` tells the Nginx master to reopen logs. Check that a normal request
increases the new `access.log` size. If the archive keeps growing, check the
container and permissions, resend `sudo /usr/bin/docker kill --signal=USR1 agora_nginx`
and verify again before compressing or removing anything. Do not force a
second rotation on the same date.

Check `systemctl status logrotate.service` and disk space after the next
rotation. Compression starts on the following rotation of each file and
temporarily needs space for both copies. Each file keeps up to 14 archives;
empty logs skip rotation, so sparse logs can span more than 14 days.

## Limit the persistent system journal on Amazon Linux 2023

Review any incident or audit holds first. Applying these limits can permanently
remove archived journals, including SSH and kernel history. Preserve required
evidence separately. Daily file rotation makes the 30-day cutoff more precise;
the size limit can shorten history. Active files can exceed the target.

Copy [90-agora-journal.conf](90-agora-journal.conf) to the host directory.
From there, check for an existing drop-in before installing:

```sh
sudo systemd-analyze cat-config systemd/journald.conf
sudo journalctl --disk-usage
sudo install -D -m 0644 -o root -g root 90-agora-journal.conf /etc/systemd/journald.conf.d/90-agora-journal.conf
sudo systemd-analyze cat-config systemd/journald.conf
```

Confirm no later settings override the limits. Apply with a restart, keeping
the journal sockets active:

```sh
sudo systemctl restart systemd-journald
sudo systemctl status systemd-journald --no-pager
sudo journalctl --disk-usage
df -h /var/log/journal
```

## Manual releases

The `app` container serves Vue. For SvelteKit, save the private Netlify `main`
build hook in `~/.config/agora/netlify-hook` (`0600`) for the release user.
Keep Netlify builds and auto publishing enabled.

For compatible releases, run `./update-agora.sh` in the host directory.
`backend` updates the full Compose stack, including Vue. `frontend` triggers
only SvelteKit. Check Netlify **Deploys** before retrying a failed hook.

The helper uses curl 7.82+ inside the Nginx container to check the API's
read-only conversation indexing route (including a primary database read)
and Vue's `index.html`. Check `docker exec agora_nginx curl --version` before
the first release. Allow about 90 seconds per upstream. Check Valkey, signed
requests and worker progress separately. A failed check stops the release
before reload or the combined Netlify trigger. Containers may already have
changed even if `service` kept the old pin. Inspect the running images and
logs before retrying; only restore previous images with a compatible schema.

Before stopping the API for a migration, block new writes, drain in-flight
requests and verify `ZCARD queue:votes:index` and `HLEN queue:votes:data`
are both zero on the queue Valkey primary. Recheck after shutdown. The API
attempts one final bounded batch. Stop the upgrade if votes remain or the
queue cannot be checked. Allow two minutes for API shutdown (use
`docker compose stop -t 120 api` for an existing container with the old
timeout, using the host's Compose file and environment overrides).

## Image versions

Set `RELEASE_TAG` in `.env` initially. The helper saves overrides in
`image-tags.env`; load it after `.env` when running Compose directly.
Update the API, invitation sender and Gathering → Mapping worker together
when their shared image changes incompatibly.

```sh
./update-agora.sh set all v2.0.0
./update-agora.sh check
./update-agora.sh pull
```

Complete [database upgrades](../../services/api/database/flyway/README.md)
before applying images. Follow the [V0136 upgrade restart order](../../services/api/database/flyway/README.md#upgrade-from-v0136)
by running `./update-agora.sh apply NAME ...`
separately for each stage; omitting names starts the entire Compose stack.
At the client stage, apply `app` for Vue and run `./update-agora.sh frontend`
for SvelteKit after confirming Netlify `main` matches the images.
[Deletion jobs](../../services/deletion-worker/README.md) deploy separately.

Before switching Gathering → Mapping to Amazon Ergo, verify worker access
to the [US inference profile and its destination Regions](https://docs.aws.amazon.com/bedrock/latest/userguide/model-card-amazon-ergo-1-0.html).
Remove previous Mapping model and region overrides to use the
[defaults](../../services/api/env.example). The API saves model IDs when
queuing work. Update the worker before the API and retain access to previous
models until queued jobs finish.

Disabling Gathering → Mapping in the API stops new jobs. Queued work can
still incur charges. Drain it before rollback or stop `gathering-to-polis-worker`
to pause processing.
