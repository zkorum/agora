import { httpErrors } from "@fastify/sensible";
import type { PostgresJsDatabase } from "drizzle-orm/postgres-js";
import type { FastifyRequest } from "fastify";
import type { FastifyPluginCallbackZod } from "fastify-type-provider-zod";
import {
    getActiveImportForUser,
    getConversationImportStatus,
} from "@/service/conversationImport/index.js";
import type { createConversationImportService } from "@/service/conversationImport/request.js";
import {
    validateIndividualCsvFiles,
    zodCsvFiles,
} from "@/service/csvImport.js";
import { MAX_CSV_FILE_SIZE } from "@/shared-app-api/csvUpload.js";
import { Dto } from "@/shared/types/dto.js";
import {
    getRequestDisplayLanguage,
    type RequestAuthentication,
} from "./request.js";

async function readCsvUpload(request: FastifyRequest) {
    const files: Partial<Record<string, string>> = {};
    const fields: Record<string, unknown> = {};
    const fieldCount = Object.keys(
        Dto.importCsvConversationFormRequest.shape,
    ).length;
    const fileCount = Object.keys(zodCsvFiles.shape).length;
    for await (const part of request.parts({
        limits: {
            fileSize: MAX_CSV_FILE_SIZE,
            files: fileCount,
            fields: fieldCount,
            fieldSize: 4096,
            parts: fieldCount + fileCount + 1,
        },
    })) {
        if (part.type === "field") {
            if (
                part.valueTruncated ||
                !Object.hasOwn(
                    Dto.importCsvConversationFormRequest.shape,
                    part.fieldname,
                ) ||
                Object.hasOwn(fields, part.fieldname)
            )
                throw httpErrors.badRequest("Invalid CSV import field");
            fields[part.fieldname] = part.value;
            continue;
        }
        if (
            !Object.hasOwn(zodCsvFiles.shape, part.fieldname) ||
            Object.hasOwn(files, part.fieldname)
        ) {
            part.file.resume();
            throw httpErrors.badRequest("Unexpected CSV file");
        }
        const buffer = await part.toBuffer();
        if (part.file.truncated)
            throw httpErrors.payloadTooLarge("CSV file too large");
        files[part.fieldname] = buffer.toString("utf8");
    }
    return { files, fields };
}

interface ConversationImportOptions {
    db: PostgresJsDatabase;
    auth: Pick<
        RequestAuthentication,
        "requireRegisteredDevice" | "requireGuestOrLoggedIn"
    >;
    submitImport:
        | ReturnType<typeof createConversationImportService>
        | undefined;
}

export const conversationImportRoutes: FastifyPluginCallbackZod<
    ConversationImportOptions
> = (api, { db, auth, submitImport }, done) => {
    async function requireImporter(request: FastifyRequest) {
        if (!submitImport)
            throw httpErrors.forbidden("Imports are currently disabled");
        const { didWrite, deviceStatus } =
            await auth.requireRegisteredDevice(request);
        return {
            submit: submitImport,
            actor: {
                userId: deviceStatus.userId,
                didWrite,
                displayLanguage: getRequestDisplayLanguage(request),
            },
        };
    }

    api.post(
        "/import",
        {
            schema: {
                body: Dto.importConversationRequest,
                response: { 200: Dto.importConversationResponse },
            },
        },
        async (request) => {
            const { submit, actor } = await requireImporter(request);
            return await submit({ ...actor, input: request.body });
        },
    );

    api.post(
        "/validate-csv",
        {
            schema: {
                consumes: ["multipart/form-data"],
                response: { 200: Dto.validateCsvResponse },
            },
        },
        async (request) => {
            await auth.requireRegisteredDevice(request);
            const { files } = await readCsvUpload(request);
            return await validateIndividualCsvFiles({ files });
        },
    );

    api.post(
        "/import-csv",
        {
            schema: {
                consumes: ["multipart/form-data"],
                response: { 200: Dto.importCsvConversationResponse },
            },
        },
        async (request) => {
            const { submit, actor } = await requireImporter(request);
            const { files, fields } = await readCsvUpload(request);
            const parsed = zodCsvFiles.safeParse(files);
            if (!parsed.success) {
                throw httpErrors.badRequest(
                    `Invalid CSV files: ${parsed.error.message}`,
                );
            }
            const form = Dto.importCsvConversationFormRequest.safeParse(fields);
            if (!form.success)
                throw httpErrors.badRequest("Invalid CSV import settings");
            return await submit({
                ...actor,
                input: {
                    ...form.data,
                    files: parsed.data,
                },
            });
        },
    );

    api.post(
        "/import/active",
        {
            schema: { response: { 200: Dto.getActiveImportResponse } },
        },
        async (request) => {
            const { deviceStatus } = await auth.requireGuestOrLoggedIn(request);
            return await getActiveImportForUser({
                db,
                userId: deviceStatus.userId,
            });
        },
    );

    api.post(
        "/import/status",
        {
            schema: {
                body: Dto.getConversationImportStatusRequest,
                response: { 200: Dto.getConversationImportStatusResponse },
            },
        },
        async (request) => {
            const { deviceStatus } = await auth.requireGuestOrLoggedIn(request);
            const status = await getConversationImportStatus({
                db,
                importSlugId: request.body.importSlugId,
                userId: deviceStatus.userId,
            });
            if (status === null) throw httpErrors.notFound("Import not found");
            return status;
        },
    );
    done();
};
