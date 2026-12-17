import { httpErrors } from "@fastify/sensible";
import type { PostgresJsDatabase } from "drizzle-orm/postgres-js";
import type { FastifyRequest } from "fastify";
import type { FastifyPluginCallbackZod } from "fastify-type-provider-zod";
import { parseJSONObject } from "parse-json-object";
import {
    deleteProjectDocument,
    listProjectDocuments,
    uploadProjectDocument,
    type ProjectDocumentFileUpload,
} from "@/service/projectDocument.js";
import {
    MAX_PROJECT_DOCUMENT_FILE_SIZE,
    PROJECT_DOCUMENT_UPLOAD_FIELD_NAMES,
} from "@/shared/projectDocument.js";
import { Dto, type ProjectDocumentUploadMetadata } from "@/shared/types/dto.js";
import type { RequestAuthentication } from "./request.js";

function parseMetadata(value: string) {
    const parsed = parseJSONObject(value);
    if (parsed === undefined)
        throw httpErrors.badRequest(
            "Project document metadata must be valid JSON",
        );
    const result = Dto.projectDocumentUploadMetadata.safeParse(parsed);
    if (!result.success)
        throw httpErrors.badRequest("Project document metadata is invalid");
    return result.data;
}

async function readDocumentUpload(request: FastifyRequest) {
    const parts = request.parts({
        limits: {
            fileSize: MAX_PROJECT_DOCUMENT_FILE_SIZE,
            files: 2,
            fields: 1,
            parts: 3,
        },
    });
    let metadata: ProjectDocumentUploadMetadata | undefined;
    let participantFile: ProjectDocumentFileUpload | undefined;
    let ownerFile: ProjectDocumentFileUpload | undefined;
    const { METADATA, PARTICIPANT_FILE, OWNER_FILE } =
        PROJECT_DOCUMENT_UPLOAD_FIELD_NAMES;
    for await (const part of parts) {
        if (part.type === "field") {
            if (
                part.fieldname !== METADATA ||
                part.valueTruncated ||
                metadata !== undefined ||
                typeof part.value !== "string"
            ) {
                throw httpErrors.badRequest(
                    "Unexpected project document metadata field",
                );
            }
            metadata = parseMetadata(part.value);
            continue;
        }

        const participant = part.fieldname === PARTICIPANT_FILE;
        const owner = part.fieldname === OWNER_FILE;
        if (
            (!participant && !owner) ||
            (participant && participantFile !== undefined) ||
            (owner && ownerFile !== undefined)
        ) {
            part.file.resume();
            throw httpErrors.badRequest(
                "Unexpected project document file field",
            );
        }
        const buffer = await part.toBuffer();
        if (
            part.file.truncated ||
            buffer.length > MAX_PROJECT_DOCUMENT_FILE_SIZE
        ) {
            throw httpErrors.payloadTooLarge(
                "Project document exceeds the maximum file size",
            );
        }
        const file = {
            buffer,
            originalFileName: part.filename,
            reportedContentType: part.mimetype,
        };
        if (participant) participantFile = file;
        else ownerFile = file;
    }
    if (metadata === undefined || participantFile === undefined) {
        throw httpErrors.badRequest(
            "Participant document file and metadata are required",
        );
    }
    return { metadata, participantFile, ownerFile };
}

interface ProjectDocumentOptions {
    db: PostgresJsDatabase;
    auth: Pick<RequestAuthentication, "requireAuthenticatedUserId">;
}

export const projectDocumentRoutes: FastifyPluginCallbackZod<
    ProjectDocumentOptions
> = (api, { db, auth }, done) => {
    api.post(
        "/list",
        {
            schema: {
                body: Dto.listProjectDocumentsRequest,
                response: { 200: Dto.listProjectDocumentsResponse },
            },
        },
        async (request) => {
            const { projectSlug } = request.body;
            return await listProjectDocuments({
                db,
                userId: await auth.requireAuthenticatedUserId(request),
                projectSlug,
            });
        },
    );

    api.post(
        "/upload",
        {
            schema: {
                consumes: ["multipart/form-data"],
                response: { 200: Dto.uploadProjectDocumentResponse },
            },
            config: { rateLimit: { max: 5, timeWindow: "1 minute" } },
        },
        async (request) => {
            const userId = await auth.requireAuthenticatedUserId(request);
            const upload = await readDocumentUpload(request);
            return await uploadProjectDocument({
                db,
                createdByUserId: userId,
                ...upload,
            });
        },
    );

    api.post(
        "/delete",
        { schema: { body: Dto.deleteProjectDocumentRequest } },
        async (request) => {
            const { projectSlug, documentId } = request.body;
            await deleteProjectDocument({
                db,
                userId: await auth.requireAuthenticatedUserId(request),
                projectSlug,
                documentId,
            });
        },
    );
    done();
};
