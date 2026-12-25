#!/bin/bash

set -euo pipefail

cd /home/ec2-user
declare -A certificates=(
    [agoracitizen.app]=www.agoracitizen.app
    [www.agoracitizen.app]=www.agoracitizen.app
)

first_stale_host() {
    local host expected served
    for host in "${!certificates[@]}"; do
        expected=$(openssl x509 -in "certbot/conf/live/${certificates[$host]}/fullchain.pem" \
            -noout -sha256 -fingerprint) || return 1
        served=$(timeout 5 openssl s_client -connect 127.0.0.1:443 -servername "$host" \
            </dev/null 2>/dev/null | openssl x509 -noout -sha256 -fingerprint) || {
            echo "Cannot read the local Nginx certificate for $host" >&2
            return 1
        }
        if [[ "$served" != "$expected" ]]; then
            echo "$host"
            return 0
        fi
    done
}

renewal_status=0
docker run --rm --name certbot \
    --log-driver=awslogs \
    --log-opt awslogs-region=eu-west-1 \
    --log-opt awslogs-group=agora-prod-docker \
    --log-opt awslogs-stream=certbot-renew \
    --mount "type=bind,src=$PWD/certbot/www,dst=/var/www/certbot" \
    --mount "type=bind,src=$PWD/certbot/conf,dst=/etc/letsencrypt" \
    --mount "type=bind,src=$PWD/certbot/logs,dst=/var/log/letsencrypt" \
    certbot/certbot renew --non-interactive || renewal_status=$?

stale_host=$(first_stale_host)
if [[ -z "$stale_host" ]]; then
    exit "$renewal_status"
fi

echo "Reloading Nginx to serve the updated certificate for $stale_host"
docker exec agora_nginx nginx -t
docker exec agora_nginx nginx -s reload
for attempt in {1..5}; do
    sleep 1
    stale_host=$(first_stale_host)
    if [[ -z "$stale_host" ]]; then
        exit "$renewal_status"
    fi
done
echo "Nginx still serves a different certificate for $stale_host after $attempt attempts" >&2
exit 1
