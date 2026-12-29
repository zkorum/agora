import type { FastifyRequest } from "fastify";
import { httpErrors } from "@fastify/sensible";
import { organizationImageMaxBytes } from "@/shared/types/organization-profile.js";

export async function readManagedImageMultipart({
    request,
    scopeField,
}: {
    request: FastifyRequest;
    scopeField: "organizationSlugId" | "projectSlugId";
}) {
    const body: Record<string, unknown> = {};
    const fields = [scopeField, "assetSlugId", "file"];
    if (scopeField === "organizationSlugId") fields.push("purpose");
    for await (const part of request.parts({
        limits: {
            fileSize: organizationImageMaxBytes + 1,
            files: 1,
            fields: fields.length - 1,
            fieldSize: 64,
            parts: fields.length + 1,
        },
    })) {
        if (
            !fields.includes(part.fieldname) ||
            (part.type === "field" && part.valueTruncated) ||
            Object.hasOwn(body, part.fieldname) ||
            (part.fieldname === "file") !== (part.type === "file")
        ) {
            if (part.type === "file") part.file.resume();
            throw httpErrors.badRequest("Unexpected image upload field");
        }
        body[part.fieldname] =
            part.type === "file"
                ? new File([new Uint8Array(await part.toBuffer())], "image")
                : part.value;
    }
    return body;
}
