#!/bin/sh
set -eu

# Expose only one-shot commands. In particular, "managed-images once" writes
# immediately, so require the same explicit opt-in as for a survey sweep.
case "${1-}" in
    accounts)
        if [ "$#" = 1 ]; then
            exec node --import tsx src/accountCleanupInspection.ts
        fi
        ;;
    survey-choices)
        if [ "$#" = 1 ]; then
            exec node --import tsx src/surveyChoicesWorker.ts run-once
        elif [ "$#" = 2 ] && [ "$2" = "--apply" ]; then
            exec node --import tsx src/surveyChoicesWorker.ts run-once --apply
        fi
        ;;
    managed-images)
        if [ "$#" = 2 ] && [ "$2" = "--apply" ]; then
            exec node --import tsx src/managedImagesWorker.ts once
        fi
        ;;
esac
echo 'Expected: accounts | survey-choices [--apply] | managed-images --apply (includes report retention)' >&2
exit 2
