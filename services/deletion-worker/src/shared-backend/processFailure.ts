/** **** WARNING: GENERATED FROM SHARED-BACKEND DIRECTORY, DO NOT MODIFY THIS FILE DIRECTLY! **** **/
// Imported first by executables only. Environment parsing and module evaluation
// can fail before a service logger exists. Node's default fatal dump prints Zod
// inputs, provider messages and nested causes directly to container stderr.
import pino from "pino";
import { z } from "zod";
import { createLogPrivacy, type LogContext } from "./logPrivacy.js";

function configurationArea(error: unknown): LogContext["configurationArea"] {
    if (!(error instanceof z.ZodError)) return undefined;
    const key = error.issues[0]?.path[0];
    if (typeof key !== "string") return "other";
    if (key.startsWith("DB_") || key.startsWith("CONNECTION_STRING"))
        return "database";
    if (key.includes("VALKEY")) return "valkey";
    if (key.startsWith("ORGANIZATION_INVITATION_")) return "invitation";
    if (key.startsWith("CONVERSATION_EMAIL_")) return "email_updates";
    if (key.includes("SES_") || key === "EMAIL_FROM_ADDRESS") return "ses";
    if (key.startsWith("TURNSTILE_")) return "turnstile";
    if (key.startsWith("TWILIO_")) return "twilio";
    if (key.startsWith("GOOGLE_")) return "google";
    if (key.includes("S3_")) return "storage";
    if (key.includes("BEDROCK")) return "bedrock";
    return "other";
}

process.once("uncaughtException", (error, failureOrigin) => {
    try {
        const message = "Backend process terminated";
        const privacy = createLogPrivacy({
            sourceRoot: new URL("../", import.meta.url),
            messageTemplates: [{ parts: [message] }],
        });
        // An uncaught exception is terminal. Do not resume processing or rely
        // on an async transport flushing before exit.
        const log = pino(privacy.options, pino.destination({ sync: true }));
        log.fatal(
            {
                event: "process_failed",
                failureOrigin,
                configurationArea: configurationArea(error),
                err: error,
            },
            message,
        );
    } finally {
        process.exit(1);
    }
});
