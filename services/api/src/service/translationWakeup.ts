import { log } from "@/app.js";
import { logApiError } from "@/logging/privacy.js";

// PostgreSQL already owns these jobs. A missed Valkey wakeup delays the
// worker until its next scan, but cannot undo the user's committed edit.
export async function wakeTranslationWorker({
    workIds,
    enqueueTranslationWork,
}: {
    workIds: number[];
    enqueueTranslationWork: (workIds: number[]) => Promise<void>;
}) {
    if (workIds.length === 0) return;
    try {
        await enqueueTranslationWork(workIds);
    } catch (error) {
        logApiError({
            logger: log,
            level: "error",
            event: { event: "dependency_failed", failure: "translationWakeup" },
            error,
        });
    }
}
