/** **** WARNING: GENERATED FROM SHARED-BACKEND DIRECTORY, DO NOT MODIFY THIS FILE DIRECTLY! **** **/
import { describe, expect, it, vi } from "vitest";
import { DrizzleFastifyLogger, safeDependencyError } from "./logger.js";

describe("DrizzleFastifyLogger", () => {
    it("never logs parameter values", () => {
        const debug = vi.fn();
        const logger = new DrizzleFastifyLogger({
            fastifyLogger: { debug },
        });

        logger.logQuery("insert into auth_attempt_email values ($1)", [123456]);

        expect(debug).toHaveBeenCalledWith(
            { event: "database_query", parameterCount: 1 },
            "Database query executed",
        );
        expect(JSON.stringify(debug.mock.calls)).not.toContain("123456");
        expect(JSON.stringify(debug.mock.calls)).not.toContain(
            "auth_attempt_email",
        );
    });
});

describe("safeDependencyError", () => {
    it("omits dependency messages while retaining safe identifiers", () => {
        const error = Object.assign(
            new Error("postgresql://user:database-password@example.invalid/db"),
            { code: "08006" },
        );

        const safeError = safeDependencyError(error);
        expect(safeError).toMatchObject({
            err: { type: "Error", code: "08006", category: "network" },
        });
        expect(JSON.stringify(safeError)).not.toContain("database-password");
    });
});
