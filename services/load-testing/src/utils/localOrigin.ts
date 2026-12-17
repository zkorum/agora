import { z } from "zod";

export const localOrigin = z
    .string()
    .regex(
        /^https?:\/\/(?:127\.0\.0\.1|localhost|\[::1\]):[1-9]\d{0,4}\/?$/,
        "Load tests require a loopback origin with an explicit port",
    )
    .transform((value) => value.replace(/\/$/, ""))
    .refine(
        (value) => Number(value.slice(value.lastIndexOf(":") + 1)) <= 65535,
    );
