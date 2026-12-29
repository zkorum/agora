#!/bin/bash
#
# Sync canonical shared-backend TypeScript source to explicit consumers.
#

set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
SHARED_BACKEND_DIR="$(dirname "$SCRIPT_DIR")"
SERVICES_DIR="$(dirname "$SHARED_BACKEND_DIR")"
COMMENT="/** **** WARNING: GENERATED FROM SHARED-BACKEND DIRECTORY, DO NOT MODIFY THIS FILE DIRECTLY! **** **/"

add_warning_headers() {
    local target_dir="$1"
    find "$target_dir" \( -name "*.ts" -o -name "*.mjs" \) -print0 | while read -r -d $'\0' file; do
        if ! grep -qF "$COMMENT" "$file"; then
            if [[ "$OSTYPE" == "darwin"* ]]; then
                sed -i '' "1s;^;$COMMENT\n;" "$file"
            else
                sed -i "1i $COMMENT" "$file"
            fi
        fi
    done
    find "$target_dir" -name "*.vue" -print0 | while read -r -d $'\0' file; do
        local vue_comment="<!-- WARNING: GENERATED FROM SHARED-BACKEND DIRECTORY, DO NOT MODIFY DIRECTLY! -->"
        if ! grep -qF "$vue_comment" "$file"; then
            if [[ "$OSTYPE" == "darwin"* ]]; then
                sed -i '' "1s;^;$vue_comment\n;" "$file"
            else
                sed -i "1i $vue_comment" "$file"
            fi
        fi
    done
}

echo "Syncing complete shared-backend source to api..."
API_TARGET="$SERVICES_DIR/api/src/shared-backend"
rsync -av --delete "$SHARED_BACKEND_DIR/src/" "$API_TARGET/"
add_warning_headers "$API_TARGET"

WORKER_TARGET="$SERVICES_DIR/conversation-email-update-worker/src/shared-backend"
if [ -d "$SERVICES_DIR/conversation-email-update-worker" ]; then
    echo "Syncing worker shared-backend subset..."
    rsync -av --delete --delete-excluded \
        --include='/config.ts' \
        --include='/conversationEmailUpdateParticipation.ts' \
        --include='/emailSubscribers.ts' \
        --include='/participantVisits.ts' \
        --include='/activityParticipation.ts' \
        --include='/conversationEmailUpdatePreference.ts' \
        --include='/conversationEmailUpdatePreferencePolicy.ts' \
        --include='/conversationEmailUpdateSnsIngress.ts' \
        --include='/db.ts' \
        --include='/dbTypes.ts' \
        --include='/databaseResources.ts' \
        --include='/email/***' \
        --include='/logger.ts' \
        --include='/logPrivacy.ts' \
        --include='/dependencyDiagnostics.ts' \
        --include='/processFailure.ts' \
        --include='/schema.ts' \
        --include='/valkey.ts' \
        --exclude='*' \
        "$SHARED_BACKEND_DIR/src/" "$WORKER_TARGET/"
    add_warning_headers "$WORKER_TARGET"
fi

if [ -d "$SERVICES_DIR/load-testing" ]; then
    echo "Syncing diagnostics protocol to load-testing..."
    LOAD_TEST_TARGET="$SERVICES_DIR/load-testing/src/shared-backend"
    mkdir -p "$LOAD_TEST_TARGET"
    rsync -av --delete --delete-excluded \
        --include='/rankingDiagnosticsProtocol.ts' --exclude='*' \
        "$SHARED_BACKEND_DIR/src/" "$LOAD_TEST_TARGET/"
    add_warning_headers "$LOAD_TEST_TARGET"
fi

DELETION_TARGET="$SERVICES_DIR/deletion-worker/src/shared-backend"
mkdir -p "$DELETION_TARGET"
rsync -a --delete --delete-excluded \
    --include='/accountContributions.ts' \
    --include='/accountLifecycle.ts' \
    --include='/accountParticipationSources.ts' \
    --include='/accountPurgeEligibility.ts' \
    --include='/comparisonAccountLifecycle.ts' \
    --include='/comparisonRetention.ts' \
    --include='/dbTypes.ts' \
    --include='/deletionIdentity.ts' \
    --include='/deletionProvenance.ts' \
    --include='/deletionRestoreJournal.ts' \
    --include='/dependencyDiagnostics.ts' \
    --include='/logger.ts' \
    --include='/logPrivacy.ts' \
    --include='/participantVisits.ts' \
    --include='/valkey.ts' \
    --include='/processFailure.ts' \
    --include='/managedImageStorage.ts' \
    --include='/projectImageReferences.ts' \
    --include='/qvAccountLifecycle.ts' \
    --include='/qvStatsRefresh.ts' \
    --include='/retainedParticipantEligibility.ts' \
    --include='/schema.ts' \
    --exclude='*' \
    "$SHARED_BACKEND_DIR/src/" "$DELETION_TARGET/"
add_warning_headers "$DELETION_TARGET"

echo "Shared-backend sync complete."
