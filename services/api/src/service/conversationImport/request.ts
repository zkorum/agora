import { httpErrors } from "@fastify/sensible";
import type { PostgresJsDatabase } from "drizzle-orm/postgres-js";
import type { z } from "zod";
import { checkFeatureAccess } from "@/shared-app-api/featureAccess.js";
import type { SupportedDisplayLanguageCodes } from "@/shared/languages.js";
import type { Dto, ImportConversationResponse } from "@/shared/types/dto.js";
import { parseImportCsvFiles, type CsvFiles } from "../csvImport.js";
import type { ImportBuffer, ImportSource } from "../importBuffer.js";
import { getPrimaryDatabase } from "@/shared-backend/db.js";
import { resolveConversationCreateTargetResult } from "../projectAccess.js";
import { getAutoProvisionedDefaultLanguage } from "../projectLanguage.js";
import type { RealtimeSSEManager } from "../realtimeSSE.js";
import { createImportRecord } from "./database.js";
import { enqueueImport } from "./index.js";

type ImportInput =
    | z.infer<typeof Dto.importConversationRequest>
    | (z.infer<typeof Dto.importCsvConversationFormRequest> & {
          files: CsvFiles;
      });

export function createConversationImportService({
    db,
    importBuffer,
    realtimeSSEManager,
    access,
}: {
    db: PostgresJsDatabase;
    importBuffer: ImportBuffer;
    realtimeSSEManager: RealtimeSSEManager;
    access: { isOrgOnly: boolean; allowedOrgs: string; allowedUsers: string };
}) {
    return async function submitImport({
        userId,
        didWrite,
        displayLanguage,
        input,
    }: {
        userId: string;
        didWrite: string;
        displayLanguage: SupportedDisplayLanguageCodes;
        input: ImportInput;
    }): Promise<ImportConversationResponse> {
        const check = checkFeatureAccess({
            ...access,
            featureEnabled: true,
            postAsOrganization: !!input.postAsOrganization,
            organizationName: input.postAsOrganization ?? "",
            userId,
        });
        if (!check.allowed) {
            throw httpErrors.forbidden(
                {
                    disabled: "Imports are currently disabled",
                    org_required: "Import feature restricted to organizations",
                    org_not_in_whitelist:
                        "This organization is not allowed to import conversations",
                    user_not_in_whitelist:
                        "This user is not allowed to import conversations",
                }[check.reason],
            );
        }

        const source: ImportSource =
            "files" in input
                ? { type: "csv", files: await parseImportCsvFiles(input.files) }
                : { type: "url", polisUrl: input.polisUrl };
        const result = await getPrimaryDatabase(db).transaction(async (tx) => {
            const destination = await resolveConversationCreateTargetResult({
                db: tx,
                userId,
                postAsOrganizationSlug: input.postAsOrganization,
                projectSlug: input.projectSlug,
                createListedPersonalProject: input.createListedPersonalProject,
                autoProvisionedDefaultLanguage:
                    getAutoProvisionedDefaultLanguage({
                        storedUserDisplayLanguage: undefined,
                        currentDisplayLanguage: displayLanguage,
                    }),
            });
            if (!destination.success) return destination;
            const record = await createImportRecord({ db: tx, userId });
            if (record.status === "active_import_exists")
                throw httpErrors.conflict(
                    "You already have an import in progress. Please wait for it to complete before starting a new one.",
                );
            return { ...destination, record };
        });
        if (!result.success) return result;

        const { projectId } = result.target;
        const { importSlugId } = await enqueueImport({
            record: result.record,
            source,
            db,
            userId,
            didWrite,
            projectId,
            importBuffer,
            realtimeSSEManager,
            formData: {
                participationMode: input.participationMode,
                isIndexed: input.isIndexed,
                aiLabelingEnabled: input.aiLabelingEnabled,
                preferredOpinionGroupCount: input.preferredOpinionGroupCount,
            },
        });
        return { success: true, importSlugId };
    };
}
