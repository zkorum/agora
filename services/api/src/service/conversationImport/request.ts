import { httpErrors } from "@fastify/sensible";
import type { PostgresJsDatabase } from "drizzle-orm/postgres-js";
import type { z } from "zod";
import { checkFeatureAccess } from "@/shared-app-api/featureAccess.js";
import type { SupportedDisplayLanguageCodes } from "@/shared/languages.js";
import type { Dto, ImportConversationResponse } from "@/shared/types/dto.js";
import type { CsvFiles } from "../csvImport.js";
import type { ImportBuffer } from "../importBuffer.js";
import type { ImportRequest } from "../importQueueContract.js";
import {
    getProjectLanguageSettings,
    resolveConversationCreateTargetResult,
} from "../projectAccess.js";
import { getAutoProvisionedDefaultLanguage } from "../projectLanguage.js";
import type { RealtimeSSEManager } from "../realtimeSSE.js";
import { getProjectTranslationTargetLanguagePolicy } from "../translationLanguageSetting.js";
import { requestConversationImport, requestUrlImport } from "./index.js";

type ImportInput =
    | z.infer<typeof Dto.importConversationRequest>
    | (z.infer<typeof Dto.importCsvConversationFormRequest> & {
          files: CsvFiles;
      });

async function resolveLanguageTargetPolicy({
    db,
    projectId,
    input,
}: {
    db: PostgresJsDatabase;
    projectId: number;
    input: ImportInput;
}): Promise<ImportRequest["formData"]["languageTargetPolicy"]> {
    if (input.languageSettingsSource !== "project_inherited") {
        return {
            source: "conversation_override",
            dynamicTranslationEnabled:
                input.multilingualSetting.dynamicTranslationEnabled,
            manualTargetLanguageCodes:
                input.multilingualSetting.additionalLanguageCodes,
        };
    }
    if (input.projectSlug === undefined) {
        throw httpErrors.badRequest(
            "Project language inheritance requires a selected project",
        );
    }
    const policy = getProjectTranslationTargetLanguagePolicy({
        languageSettings: await getProjectLanguageSettings({ db, projectId }),
    });
    return {
        source: "project_inherited",
        dynamicTranslationEnabled: policy.dynamicTranslationEnabled,
        effectiveTargetLanguageCodes: policy.effectiveTargetLanguageCodes,
    };
}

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

        const result = await resolveConversationCreateTargetResult({
            db,
            userId,
            postAsOrganizationSlug: input.postAsOrganization,
            projectSlug: input.projectSlug,
            autoProvisionedDefaultLanguage: getAutoProvisionedDefaultLanguage({
                storedUserDisplayLanguage: undefined,
                currentDisplayLanguage: displayLanguage,
            }),
        });
        if (!result.success) return result;

        const { projectId } = result.target;
        const params = {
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
                languageTargetPolicy: await resolveLanguageTargetPolicy({
                    db,
                    projectId,
                    input,
                }),
            },
        };
        const { importSlugId } =
            "files" in input
                ? await requestConversationImport({
                      ...params,
                      files: input.files,
                  })
                : await requestUrlImport({
                      ...params,
                      polisUrl: input.polisUrl,
                  });
        return { success: true, importSlugId };
    };
}
