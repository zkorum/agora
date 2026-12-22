#!/bin/bash
#
# Sync universal shared code to ALL services (frontend + backend)
#

set -euo pipefail

# Get the directory where this script is located
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
SHARED_DIR="$(dirname "$SCRIPT_DIR")"
SERVICES_DIR="$(dirname "$SHARED_DIR")"

# List of TypeScript services to sync to. Python services consume generated
# artifacts instead of synced TypeScript source.
ALL_SERVICES=("agora" "api" "conversation-email-update-worker" "load-testing" "deletion-worker")

# Warning comment to add to synced files
COMMENT="/** **** WARNING: GENERATED FROM SHARED DIRECTORY, DO NOT MODIFY THIS FILE DIRECTLY! **** **/"

echo "Syncing universal shared code to all services..."

# Sync to each service
for service in "${ALL_SERVICES[@]}"; do
    TARGET_DIR="$SERVICES_DIR/$service/src/shared"

    # Check if service directory exists
    if [ ! -d "$SERVICES_DIR/$service" ]; then
        echo "Warning: Service directory $service does not exist yet, skipping..."
        continue
    fi

    echo "  → Syncing to $service..."

    # Use rsync to copy files
    if [ "$service" = "deletion-worker" ]; then
        # This one-shot policy only consumes the schema's contracts.
        mkdir -p "$TARGET_DIR"
        (cd "$SHARED_DIR/src" && rsync -aR {branding/emailBranding,gatheringLimits,gatheringToPolisGeneration,languages,organizationAccess,participationMode,projectDocument,projectSurvey,surveyChoice,surveyGeography,shared,types/project,utils/qv}.ts "$TARGET_DIR/")
    else
        rsync -av --delete "$SHARED_DIR/src/" "$TARGET_DIR/"
    fi

    # Add warning comment to all TypeScript files
    find "$TARGET_DIR" -name "*.ts" -print0 | while read -r -d $'\0' file; do
        # Check if the comment already exists in the file
        if ! grep -qF "$COMMENT" "$file"; then
            # Add comment at the beginning of the file
            if [[ "$OSTYPE" == "darwin"* ]]; then
                # macOS
                sed -i '' "1s;^;$COMMENT\n;" "$file"
            else
                # Linux
                sed -i "1i $COMMENT" "$file"
            fi
        fi
    done
    find "$TARGET_DIR" -name "*.vue" -print0 | while read -r -d $'\0' file; do
        VUE_COMMENT="<!-- WARNING: GENERATED FROM SHARED DIRECTORY, DO NOT MODIFY DIRECTLY! -->"
        if ! grep -qF "$VUE_COMMENT" "$file"; then
            if [[ "$OSTYPE" == "darwin"* ]]; then
                sed -i '' "1s;^;$VUE_COMMENT\n;" "$file"
            else
                sed -i "1i $VUE_COMMENT" "$file"
            fi
        fi
    done
done

echo "✓ Universal sync complete!"
