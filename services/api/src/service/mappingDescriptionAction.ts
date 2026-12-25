import { and, eq } from "drizzle-orm";
import type { PostgresJsDatabase } from "drizzle-orm/postgres-js";
import { getPrimaryDatabase } from "@/shared-backend/db.js";
import { opinionGroupCandidateDescriptionLocaleRequestTable as requests } from "@/shared-backend/schema.js";
import type { SupportedDisplayLanguageCodes } from "@/shared/languages.js";
import type { AnalysisViewOption } from "./opinionGroupAnalysis.js";

export async function mappingDescriptionAction({
    db,
    candidateId,
    locale,
    hasEnglish,
    options,
}: {
    db: PostgresJsDatabase;
    candidateId: number;
    locale: SupportedDisplayLanguageCodes;
    hasEnglish: boolean;
    options: readonly AnalysisViewOption[];
}): Promise<"automatic" | "generate" | "pending"> {
    const pending = await getPrimaryDatabase(db)
        .select({ id: requests.id })
        .from(requests)
        .where(
            and(
                eq(requests.candidateId, candidateId),
                eq(requests.locale, locale),
            ),
        );
    if (pending.length) return "pending";
    const preferred = options.find(
        (option) => option.view === "facilitator_preference",
    );
    const main =
        preferred?.status === "unavailable"
            ? options.find((option) => option.view === "auto")
            : preferred;
    const isMain =
        main &&
        main.status !== "unavailable" &&
        main.candidate.candidateId === candidateId;
    return isMain || hasEnglish ? "automatic" : "generate";
}
