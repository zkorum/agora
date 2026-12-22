import { and, eq, exists, isNull, notInArray, or } from "drizzle-orm";
import type { ReplicaDatabase } from "@/shared-backend/db.js";
import {
    projectContentTable as content,
    projectTable as project,
    projectTranslationTargetLanguageTable as target,
} from "@/shared-backend/schema.js";
import {
    ZodSupportedDisplayLanguageCodes,
    type SupportedDisplayLanguageCodes,
} from "@/shared/languages.js";
import { getImplicitDefaultDisplayLanguage } from "./projectLanguage.js";

export function configuredProjectLanguage({
    db,
    displayLanguage,
}: {
    db: ReplicaDatabase;
    displayLanguage: SupportedDisplayLanguageCodes;
}) {
    const defaultLanguage = getImplicitDefaultDisplayLanguage();
    const matchesDefault =
        displayLanguage === defaultLanguage
            ? or(
                  isNull(content.sourceLanguageCode),
                  notInArray(
                      content.sourceLanguageCode,
                      ZodSupportedDisplayLanguageCodes.options.filter(
                          (code) => code !== defaultLanguage,
                      ),
                  ),
              )
            : eq(content.sourceLanguageCode, displayLanguage);
    const selected = db
        .select({ id: target.id })
        .from(target)
        .where(
            and(
                eq(target.projectId, project.id),
                eq(target.languageCode, displayLanguage),
                isNull(target.deletedAt),
            ),
        );
    return or(matchesDefault, exists(selected));
}
