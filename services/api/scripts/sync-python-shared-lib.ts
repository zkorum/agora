import { toPythonEnumMember } from "./sync-schema-lib.js";
import { organizationRolesWithCapability } from "../src/shared/organizationAccess.js";

const STRING_LITERAL_PATTERN = /"((?:[^"\\]|\\.)*)"/g;

export interface SharedTypesSources {
    languagesTs: string;
    sharedTs: string;
}

export function parseStringLiteralZodEnum({
    source,
    exportName,
}: {
    source: string;
    exportName: string;
}): string[] {
    const enumBody = findStringLiteralZodEnumBody({ source, exportName });
    const values: string[] = [];
    for (const stringMatch of enumBody.matchAll(STRING_LITERAL_PATTERN)) {
        const parsed: unknown = JSON.parse(`"${stringMatch[1]}"`);
        if (typeof parsed !== "string") {
            throw new Error(`${exportName} must contain only string literals`);
        }
        values.push(parsed);
    }

    if (values.length === 0) {
        throw new Error(`${exportName} cannot be empty`);
    }

    return values;
}

function findStringLiteralZodEnumBody({
    source,
    exportName,
}: {
    source: string;
    exportName: string;
}): string {
    const directEnumPattern = new RegExp(
        `export\\s+const\\s+${exportName}\\s*=\\s*z\\.enum\\(\\s*\\[([\\s\\S]*?)\\]\\s*\\)`,
        "m",
    );
    const directEnumMatch = directEnumPattern.exec(source);
    if (directEnumMatch !== null) {
        return directEnumMatch[1];
    }

    const extractedEnumPattern = new RegExp(
        `export\\s+const\\s+${exportName}\\s*=\\s*[A-Za-z_$][\\w$]*\\.extract\\(\\s*\\[([\\s\\S]*?)\\]\\s*\\)`,
        "m",
    );
    const extractedEnumMatch = extractedEnumPattern.exec(source);
    if (extractedEnumMatch !== null) {
        return extractedEnumMatch[1];
    }

    throw new Error(
        `Could not find ${exportName} z.enum([...]) or enum.extract([...])`,
    );
}

export function parseDisplayLanguageCodes(source: string): string[] {
    return parseStringLiteralZodEnum({
        source,
        exportName: "ZodSupportedDisplayLanguageCodes",
    });
}

export function parseNumericExport({
    source,
    exportName,
}: {
    source: string;
    exportName: string;
}): number {
    const exportPattern = new RegExp(
        `export\\s+const\\s+${exportName}\\s*=\\s*(\\d+)`,
        "m",
    );
    const match = exportPattern.exec(source);
    if (match === null) {
        throw new Error(`Could not find numeric export ${exportName}`);
    }
    return Number.parseInt(match[1], 10);
}

function formatDisplayLanguageTuple({
    name,
    values,
}: {
    name: string;
    values: string[];
}): string {
    const formattedValues = values
        .map((value) => `    DisplayLanguageCode.${toPythonEnumMember(value)},`)
        .join("\n");
    return `${name}: tuple[DisplayLanguageCode, ...] = (\n${formattedValues}\n)`;
}

interface PythonSharedSection {
    title: string;
    body: string;
}

function generateDisplayLanguageSection({
    languagesTs,
}: SharedTypesSources): PythonSharedSection {
    const displayLanguageCodes = parseDisplayLanguageCodes(languagesTs);
    const targetLanguageCodes = displayLanguageCodes.filter(
        (code) => code !== "en",
    );
    return {
        title: "Display Languages",
        body: `${formatDisplayLanguageTuple({
            name: "SUPPORTED_DISPLAY_LANGUAGE_CODES",
            values: displayLanguageCodes,
        })}\n\n${formatDisplayLanguageTuple({
            name: "SUPPORTED_TRANSLATION_TARGET_LANGUAGE_CODES",
            values: targetLanguageCodes,
        })}`,
    };
}

function generateLengthConstantsSection({
    sharedTs,
}: SharedTypesSources): PythonSharedSection {
    const constants = [
        "MAX_LENGTH_CONVERSATION_TITLE",
        "MAX_LENGTH_BODY_HTML",
        "MAX_LENGTH_CONVERSATION_BODY",
        "MAX_LENGTH_CONVERSATION_BODY_HTML",
        "LEGACY_MAX_LENGTH_CONVERSATION_BODY_HTML_OUTPUT",
        "MAX_CONVERSATION_LANGUAGE_DETECTION_BODY_CHARS",
        "MIN_CONVERSATION_LANGUAGE_DETECTION_CHARS",
        "MAX_LENGTH_OPINION_HTML_OUTPUT",
    ];
    return {
        title: "Length Constants",
        body: constants
            .map(
                (name) =>
                    `${name}: int = ${String(
                        parseNumericExport({
                            source: sharedTs,
                            exportName: name,
                        }),
                    )}`,
            )
            .join("\n"),
    };
}

const PYTHON_SHARED_SECTION_GENERATORS = [
    generateDisplayLanguageSection,
    generateLengthConstantsSection,
    (): PythonSharedSection => ({
        title: "Organization Roles",
        body: `CONVERSATION_CREATE_ORGANIZATION_ROLES: tuple[str, ...] = (${organizationRolesWithCapability("conversation_create").map((role) => JSON.stringify(role)).join(", ")},)`,
    }),
    ({ sharedTs }: SharedTypesSources): PythonSharedSection => ({
        title: "Import Lifecycle",
        body: `MAX_CONVERSATION_IMPORT_DURATION_MS: int = ${String(
            parseNumericExport({
                source: sharedTs,
                exportName: "MAX_CONVERSATION_IMPORT_DURATION_MS",
            }),
        )}`,
    }),
];

export function generatePythonSharedTypes({
    sources,
    sourcePaths,
}: {
    sources: SharedTypesSources;
    sourcePaths: string[];
}): string {
    const sections = PYTHON_SHARED_SECTION_GENERATORS.map((generateSection) =>
        generateSection(sources),
    );
    const sourceList = sourcePaths.map((path) => `#   ${path}`).join("\n");
    const sectionBody = sections
        .map((section) => `# ${section.title}\n${section.body}`)
        .join("\n\n");
    return `# WARNING: GENERATED FILE. DO NOT EDIT.\n${sourceList}\nfrom __future__ import annotations\n\nfrom .generated_models import DisplayLanguageCode\n\n${sectionBody}\n`;
}
