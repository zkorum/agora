/** **** WARNING: GENERATED FROM SHARED-BACKEND DIRECTORY, DO NOT MODIFY THIS FILE DIRECTLY! **** **/
import { type Logger } from "drizzle-orm";
import type { BaseLogger } from "pino";

import { createLogErrorProjector } from "./logPrivacy.js";

const project = createLogErrorProjector({
    sourceRoot: new URL("../", import.meta.url),
});

export function safeDependencyError(error: unknown) {
    return { err: project(error) };
}

export class DrizzleFastifyLogger implements Logger {
    private readonly logger: Pick<BaseLogger, "debug">;

    constructor({
        fastifyLogger,
    }: {
        fastifyLogger: Pick<BaseLogger, "debug">;
    }) {
        this.logger = fastifyLogger;
    }
    logQuery(_query: string, params: unknown[]): void {
        this.logger.debug(
            { event: "database_query", parameterCount: params.length },
            "Database query executed",
        );
    }
}
