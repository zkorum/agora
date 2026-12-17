#!/bin/bash

set -euo pipefail

cd -- "$(dirname -- "${BASH_SOURCE[0]}")"

mode=${1-all}
usage() {
  echo "Usage: $0 [all|backend|frontend|check] | set NAME|all TAG | service NAME TAG | pull|apply [NAME ...]" >&2
  exit 2
}
if [[ $mode == set || $mode == service ]]; then
  (( $# == 3 )) || usage
  service=$2
  tag=$3
  case "$service" in
    all) [[ $mode == set && $tag != --reset ]] || usage; key=RELEASE_TAG ;;
    app) key=AGORA_IMAGE_TAG ;;
    conversation-email-update-worker) key=EMAIL_UPDATE_WORKER_IMAGE_TAG ;;
    api|organization-invitation-email-worker|gathering-to-polis-worker|export-worker|\
    credit-voting-worker|scoring-worker|import-worker|math-updater|ai-description-retry-worker|\
    description-translation-retry-worker|content-translation-worker)
      key=$(printf '%s_IMAGE_TAG' "$service" | tr '[:lower:]-' '[:upper:]_') ;;
    *) usage ;;
  esac
  [[ $tag == --reset || $tag =~ ^[a-zA-Z0-9_][a-zA-Z0-9_.-]{0,127}$ ]] || usage
elif [[ $mode == pull || $mode == apply ]]; then
  shift
  for service in "$@"; do
    [[ $service =~ ^[a-z][a-z0-9-]*$ ]] || usage
  done
elif (( $# > 1 )) || [[ ! $mode =~ ^(all|backend|frontend|check)$ ]]; then
  usage
fi

# Check the hook before changing EC2 on a combined release.
if [[ $mode == all || $mode == frontend ]]; then
  hook_file="$HOME/.config/agora/netlify-hook"
  if [[ ! -r $hook_file ]] || ! hook=$(<"$hook_file") ||
    [[ ! $hook =~ ^https://api\.netlify\.com/build_hooks/[a-zA-Z0-9_-]+$ ]]; then
    echo "Missing or invalid Netlify build hook in $hook_file" >&2
    exit 1
  fi
  command -v curl >/dev/null || { echo "curl is required for Netlify" >&2; exit 1; }
fi

file=docker-compose.yml
if [[ $mode != frontend && -f docker-compose-production.yml ]]; then
  if [[ -f $file ]]; then
    echo "Both docker-compose.yml and docker-compose-production.yml exist. Move the comparison copy aside before using this helper." >&2
    exit 1
  fi
  file=docker-compose-production.yml
fi
cli=(docker compose)
if [[ $mode != frontend ]] && command -v docker-compose >/dev/null && ! docker compose version >/dev/null 2>&1; then
  cli=(docker-compose)
fi
pins=image-tags.env
compose() {
  local -a args=(-f "$file")
  if [[ -f $pins ]]; then
    if [[ -f .env ]]; then args+=(--env-file .env); fi
    args+=(--env-file "$pins")
  fi
  "${cli[@]}" "${args[@]}" "$@"
}

reload_nginx() {
  compose exec -T nginx nginx -t
  compose exec -T nginx nginx -s reload
}

if [[ $mode == check ]]; then
  compose config --quiet
  compose config --services
  compose config --images
  exit
fi

if [[ $mode == pull ]]; then
  compose pull "$@"
  exit
fi

if [[ $mode == apply ]]; then
  if (( $# == 0 )); then
    compose up -d --pull never
    reload_nginx
  else
    compose up -d --no-deps --pull never "$@"
    case " $* " in *" api "*|*" app "*) reload_nginx ;; esac
  fi
  exit
fi

if [[ $mode == set || $mode == service ]]; then
  # Stage the pin separately. Never parse or rewrite the host's secrets.
  candidate=$(mktemp ./image-tags.env.XXXXXX)
  trap 'rm -f -- "$candidate"' EXIT
  if [[ $service != all && -f $pins ]]; then
    awk -F= -v key="$key" '$1 != key' "$pins" > "$candidate"
  fi
  if [[ $tag != --reset ]]; then printf '%s=%s\n' "$key" "$tag" >> "$candidate"; fi
  pins=$candidate
  if [[ $service == all ]]; then
    images=$(compose config --images)
    while IFS= read -r image; do
      if [[ $image == quay.io/zkorum/agora-* && $image != *":$tag" ]]; then
        echo "Unexpected image tag for $image. Check host overrides." >&2
        exit 1
      fi
    done <<< "$images"
  else
    image=$(compose config --images "$service")
    if [[ -z $image || $image == *$'\n'* || ( $tag != --reset && $image != *":$tag" ) ]]; then
      echo "Check the Compose image and any exported $key override for $service." >&2
      exit 1
    fi
  fi
  if [[ $mode == service ]]; then
    compose pull "$service"
    compose up -d --no-deps --pull never "$service"
  fi
  mv -- "$candidate" image-tags.env
  pins=image-tags.env
  if [[ $mode == set ]]; then
    echo "Saved $service: $tag. No services changed."
    exit
  fi
  if [[ $service == api || $service == app ]]; then reload_nginx; fi
  echo "Updated $service to $image."
  exit
fi

if [[ $mode != frontend ]]; then
  compose config --quiet
  compose pull
  compose up -d --pull never
  reload_nginx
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
