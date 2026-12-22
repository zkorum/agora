#!/bin/bash
#
# Sync shared-app-api code to frontend (agora) and API only
#

set -euo pipefail

# Step 1: Use rsync to copy from source to api
rsync -av --delete ./src/ ../api/src/shared-app-api/

# Step 2: Use rsync again to copy from source to front
rsync -av --delete ./src/ ../agora/src/shared-app-api/

comment="/** **** WARNING: GENERATED FROM SHARED-APP-API DIRECTORY, DO NOT MODIFY THIS FILE DIRECTLY! **** **/"
find ../agora/src/shared-app-api/ ../api/src/shared-app-api/ -name "*.ts" -print0 | while read -r -d $'\0' file
do
  if ! grep -qF "$comment" "$file"; then
      if [[ "$OSTYPE" == "darwin"* ]]; then
        sed -i '' "1s;^;$comment\n;" "$file"
      else
        sed -i "1i $comment" "$file"
      fi
  fi
done
