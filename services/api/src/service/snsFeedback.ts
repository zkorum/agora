import { dependencyCall } from "@/shared-backend/dependencyDiagnostics.js";
import { httpErrors } from "@fastify/sensible";
import type { FastifyBaseLogger } from "fastify";

// The URL is a bearer capability. Only call after the ingress has verified
// the signature, topic, hostname and subscription token.
export async function confirmSubscription({
    url,
    purpose,
    log,
}: {
    url: URL;
    purpose: "invitation" | "conversation_update";
    log: FastifyBaseLogger;
}) {
    try {
        await dependencyCall({
            dependency: "sns",
            operation: "ConfirmSubscription",
            purpose,
            run: async () => {
                const response = await fetch(url, {
                    redirect: "error",
                    signal: AbortSignal.timeout(5_000),
                });
                if (!response.ok)
                    throw Object.assign(
                        new Error("Unable to confirm SNS subscription"),
                        { status: response.status },
                    );
            },
        });
        log.info(
            { event: "sns_confirmed", purpose },
            "SNS subscription confirmed",
        );
    } catch (error) {
        const failure = httpErrors.serviceUnavailable();
        failure.cause = error;
        throw failure;
    }
}
