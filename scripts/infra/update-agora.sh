#!/bin/bash

set -euo pipefail

cd -- "$(dirname -- "${BASH_SOURCE[0]}")"

mode=${1-all}
if (( $# > 1 )) || [[ ! $mode =~ ^(all|backend|frontend)$ ]]; then
  echo "Usage: $0 [all|backend|frontend]" >&2
  exit 2
fi

# Check the hook before changing EC2 on a combined release.
if [[ $mode != backend ]]; then
  hook_file="$HOME/.config/agora/netlify-hook"
  if [[ ! -r $hook_file ]] || ! hook=$(<"$hook_file") ||
    [[ ! $hook =~ ^https://api\.netlify\.com/build_hooks/[a-zA-Z0-9_-]+$ ]]; then
    echo "Missing or invalid Netlify build hook in $hook_file" >&2
    exit 1
  fi
  command -v curl >/dev/null || { echo "curl is required for Netlify" >&2; exit 1; }
fi

compose() {
  docker compose -f docker-compose-production.yml "$@"
}

if [[ $mode != frontend ]]; then
  compose config --quiet
  compose pull
  compose up -d --pull never
  compose exec -T nginx nginx -t
  compose exec -T nginx nginx -s reload
  echo "EC2 stack updated and Nginx reloaded."
fi

if [[ $mode != backend ]]; then
  # Keep the private URL out of the process list. Never retry a lost POST.
  if ! status=$(curl -q -fsS --max-time 30 --data '{}' --output /dev/null \
    --write-out '%{http_code}' --config - <<<"url = \"$hook\"") ||
    [[ $status != 2?? ]]; then
    echo "Netlify trigger not confirmed. Check Deploys before retrying with $0 frontend." >&2
    exit 1
  fi
  echo "Netlify build requested. Check Deploys for publication."
fi
