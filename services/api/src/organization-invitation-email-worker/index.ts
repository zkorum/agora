import "../shared-backend/processFailure.js";
import { statSync } from "node:fs";
import { setTimeout } from "node:timers/promises";
import {
    config,
    log as appLog,
    organizationInvitationSesSettings,
    server,
} from "../app.js";
import { logApiError } from "../logging/privacy.js";
import { createManagedPostgresDatabase } from "../shared-backend/db.js";
import {
    applyNextOrganizationInvitationFeedback,
    scrubOldOrganizationInvitationAttemptDigests,
} from "../service/organizationInvitationEmailFeedback.js";
import { expireOrganizationInvitations } from "../service/organizationInvitations.js";
import {
    createOrganizationInvitationSesSender,
    dispatchOrganizationInvitation,
} from "../service/organizationInvitationSesDelivery.js";

const log = appLog.child({ service: "organization-invitation-email-worker" });

async function run(): Promise<void> {
    const settings = organizationInvitationSesSettings;
    if (!settings)
        throw new Error(
            "SES mode is required to run the organization invitation email worker",
        );
    const provider = createOrganizationInvitationSesSender(
        settings,
        (error) => {
            logApiError({
                logger: log,
                level: "warn",
                event: { event: "dependency_failed" },
                error,
            });
        },
    );
    const shutdown = new AbortController();
    const isStopping = () => shutdown.signal.aborted;
    const stop = () => {
        shutdown.abort();
    };
    process.once("SIGINT", stop);
    process.once("SIGTERM", stop);
    try {
        const { db, close } = await createManagedPostgresDatabase({
            config,
            log,
        });
        try {
            log.info("Organization invitation email worker started");
            let providerPausedUntil = 0;
            let nextMaintenance = 0;
            let nextDigestScrub = 0;
            let wasPaused = false;
            const isPaused = () => {
                if (
                    isStopping() ||
                    config.ORGANIZATION_INVITATION_EMAIL_KILL_SWITCH ||
                    Date.now() < providerPausedUntil
                )
                    return true;
                const path = config.ORGANIZATION_INVITATION_PAUSE_FILE;
                return (
                    path !== undefined &&
                    statSync(path, { throwIfNoEntry: false }) !== undefined
                );
            };

            while (!isStopping()) {
                let delay = 3_000;
                try {
                    if (Date.now() >= nextMaintenance) {
                        await expireOrganizationInvitations({ db });
                        nextMaintenance = Date.now() + 30_000;
                    }
                    if (Date.now() >= nextDigestScrub) {
                        await scrubOldOrganizationInvitationAttemptDigests(db);
                        nextDigestScrub = Date.now() + 60_000;
                    }
                    let feedbackApplied = 0;
                    while (
                        !isStopping() &&
                        feedbackApplied < 50 &&
                        (await applyNextOrganizationInvitationFeedback(db))
                    )
                        feedbackApplied += 1;
                    if (feedbackApplied > 0)
                        log.info(
                            {
                                event: "feedback_applied",
                                count: feedbackApplied,
                            },
                            "Invitation feedback applied",
                        );
                    if (isStopping()) break;
                    if (feedbackApplied === 50) continue;

                    const paused = isPaused();
                    if (paused !== wasPaused) {
                        if (paused)
                            log.info(
                                {
                                    pauseReason:
                                        config.ORGANIZATION_INVITATION_EMAIL_KILL_SWITCH
                                            ? "kill_switch"
                                            : Date.now() < providerPausedUntil
                                              ? "provider_backoff"
                                              : "pause_file",
                                },
                                "Organization invitation email dispatch paused",
                            );
                        else
                            log.info(
                                "Organization invitation email dispatch resumed",
                            );
                        wasPaused = paused;
                    }
                    const outcome = await dispatchOrganizationInvitation({
                        db,
                        settings,
                        isPaused,
                        send: provider.send,
                    });
                    if (
                        outcome !== "idle" &&
                        outcome !== "skipped" &&
                        outcome !== "superseded"
                    ) {
                        log[outcome === "accepted" ? "info" : "warn"](
                            {
                                event: "invitation_dispatch",
                                deliveryOutcome: outcome,
                                provider: "ses",
                            },
                            "Invitation dispatch outcome",
                        );
                    }
                    if (outcome === "provider_blocked") {
                        providerPausedUntil = Date.now() + 5 * 60_000;
                        log.warn(
                            "Organization invitation credentials or SES unavailable; dispatch is temporarily paused",
                        );
                    }
                    if (outcome !== "idle") delay = 1_000;
                } catch (error) {
                    logApiError({
                        logger: log,
                        level: "error",
                        event: { event: "application_error" },
                        error,
                    });
                    delay = 5_000;
                }
                try {
                    await setTimeout(delay, undefined, {
                        signal: shutdown.signal,
                    });
                } catch (error) {
                    if (!isStopping()) throw error;
                }
            }
        } finally {
            await close();
        }
    } finally {
        provider.close();
        process.off("SIGINT", stop);
        process.off("SIGTERM", stop);
    }
}

try {
    await run();
    log.info({ event: "worker_stopped" }, "Worker stopped");
} catch (error) {
    logApiError({
        logger: log,
        level: "error",
        event: { event: "worker_failed" },
        error,
    });
    process.exitCode = 1;
} finally {
    await server.close();
}
