import {
    zodImportFailureReason,
    zodParticipationMode,
    zodSlugId,
} from "@/shared/types/zod.js";
import { z } from "zod";
import { zodCsvFiles } from "./csvImport.js";

function withJsonSchemaId<T extends z.ZodType>(id: string, schema: T): T {
    return schema.meta({ id });
}

const zodImportFormData = withJsonSchemaId(
    "ImportFormData",
    z
        .object({
            participationMode: zodParticipationMode,
            isIndexed: z.boolean(),
            aiLabelingEnabled: z.boolean().default(true),
            preferredOpinionGroupCount: z
                .number()
                .int()
                .min(2)
                .max(6)
                .nullable()
                .optional(),
        })
        .strict(),
);

const zodImportRequestBase = withJsonSchemaId(
    "ImportRequestBase",
    z
        .object({
            importSlugId: z.string(),
            userId: z.uuid(),
            actorUserId: z.uuid(),
            projectId: z.number().int().positive(),
            formData: zodImportFormData,
            didWrite: z.string(),
        })
        .strict(),
);

const zodImportCsvFiles = withJsonSchemaId("CsvFiles", zodCsvFiles);

const zodCsvImportRequest = withJsonSchemaId(
    "CsvImportRequest",
    zodImportRequestBase.extend({
        type: z.literal("csv"),
        files: zodImportCsvFiles,
    }),
);

const zodUrlImportRequest = withJsonSchemaId(
    "UrlImportRequest",
    zodImportRequestBase.extend({
        type: z.literal("url"),
        polisUrl: z.string(),
    }),
);

export const zodImportRequest = z.discriminatedUnion("type", [
    zodCsvImportRequest,
    zodUrlImportRequest,
]);

export const zodMinimalImportRequest = withJsonSchemaId(
    "MinimalImportRequest",
    z
        .object({
            importSlugId: z.string(),
            userId: z.uuid(),
        })
        .loose(),
);

export const zodImportNotificationEvent = withJsonSchemaId(
    "ImportWorkerEvent",
    z
        .object({
            type: z.literal("import_notification"),
            userId: z.string(),
            notificationSlugId: zodSlugId,
            notificationCreatedAt: z.iso.datetime({ offset: true }),
            notificationIsRead: z.boolean(),
            importId: z.number().int(),
            importSlugId: zodSlugId,
            conversationId: z.number().int().nullable(),
            conversationSlugId: zodSlugId.optional(),
            conversationTitle: z.string().optional(),
            failureReason: zodImportFailureReason.optional(),
            broadcastNewConversation: z.boolean().default(false),
        })
        .strict(),
);

export const zodImportWorkerEvent = zodImportNotificationEvent;

export const zodImportWorkerContracts = withJsonSchemaId(
    "ImportWorkerContracts",
    z
        .object({
            importRequest: zodImportRequest,
            minimalImportRequest: zodMinimalImportRequest,
            importWorkerEvent: zodImportWorkerEvent,
        })
        .strict(),
);

export type ImportRequest = z.infer<typeof zodImportRequest>;
export type ImportWorkerEvent = z.infer<typeof zodImportWorkerEvent>;
