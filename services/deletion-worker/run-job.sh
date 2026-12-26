#!/bin/sh
set -eu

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
    export-references)
        shift
        if [ "$#" = 0 ] || { [ "$#" = 1 ] && [ "$1" = "--apply" ]; }; then
            exec node --import tsx src/exportReferencesWorker.ts "$@"
        fi
        ;;
    managed-images)
        if [ "$#" = 2 ] && [ "$2" = "--apply" ]; then
            exec node --import tsx src/managedImagesWorker.ts once
        fi
        ;;
esac
echo 'Expected: accounts | survey-choices [--apply] | export-references [--apply] | managed-images --apply (includes report retention)' >&2
exit 2
