import { httpErrors } from "@fastify/sensible";

export function rateLimitError({
    retryAfterSeconds,
    message,
}: {
    retryAfterSeconds: number;
    message?: string;
}) {
    const error =
        message === undefined
            ? httpErrors.tooManyRequests()
            : httpErrors.tooManyRequests(message);
    error.headers = {
        "Retry-After": String(Math.max(1, Math.ceil(retryAfterSeconds))),
    };
    return error;
}
