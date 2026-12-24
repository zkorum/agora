import { httpErrors } from "@fastify/sensible";
import {
    and,
    arrayOverlaps,
    asc,
    count,
    desc,
    eq,
    gt,
    inArray,
    isNotNull,
    isNull,
    lte,
    like,
    or,
    sql,
} from "drizzle-orm";
import type { ReplicaDatabase } from "@/shared-backend/db.js";
import type { SupportedDisplayLanguageCodes } from "@/shared/languages.js";
import type { PostgresJsDatabase } from "drizzle-orm/postgres-js";
import {
    surveyGeographicChoiceTable,
    surveyQuestionTable as prompt,
    conversationTable,
    surveyQuestionOptionTable as storedOption,
    geographicAreaTable as area,
    geographicDatasetTable as dataset,
} from "@/shared-backend/schema.js";
import {
    geographicLevels,
    geographicSearchText,
    type GeographicLevel,
    type SurveyGeography,
    type GeographyRequest,
    type GeographicArea,
    type GeographyResponse,
} from "@/shared/surveyGeography.js";
import type {
    SurveyAggregateRow,
    SurveyQuestionConfig,
} from "@/shared/types/zod.js";

function areaAtRevision(revision: number | typeof dataset.revision) {
    return and(
        lte(area.validFrom, revision),
        or(isNull(area.validUntil), gt(area.validUntil, revision)),
    );
}

export const areaInDataset = or(
    and(isNull(dataset.revision), eq(area.edition, dataset.edition)),
    areaAtRevision(dataset.revision),
);

export const choiceEdition = sql<string>`coalesce(${surveyGeographicChoiceTable.surveyEdition}, ${surveyGeographicChoiceTable.edition})`;

const fields = {
    code: area.code,
    localizedNames: area.localizedNames,
    level: area.level,
    name: area.name,
    ancestors: area.ancestors,
};

function displayArea({
    place,
    language,
}: {
    place: GeographicArea & {
        localizedNames: typeof area.$inferSelect.localizedNames;
    };
    language: SupportedDisplayLanguageCodes;
}): GeographicArea {
    const { localizedNames, ...row } = place;
    return { ...row, name: localizedNames[language] ?? row.name };
}

export async function geographicReportRows({
    db,
    displayLanguage,
    conversationId,
    rows,
}: {
    db: ReplicaDatabase;
    displayLanguage: SupportedDisplayLanguageCodes;
    conversationId: number;
    rows: SurveyAggregateRow[];
}) {
    if (!rows.length) return rows;
    const choice = surveyGeographicChoiceTable;
    const activityOptions = new Set<string>();
    const projectOptions = new Set<string>();
    for (const row of rows) {
        const ids =
            row.surveyScope === "project" ? projectOptions : activityOptions;
        ids.add(row.optionId);
    }
    const matches = await db
        .select({
            activityQuestion: prompt.slugId,
            projectQuestion: prompt.projectQuestionId,
            activityOption: storedOption.slugId,
            projectOption: storedOption.projectOptionId,
            edition: choiceEdition,
            place: fields,
        })
        .from(choice)
        .innerJoin(storedOption, eq(storedOption.id, choice.optionId))
        .innerJoin(prompt, eq(prompt.id, storedOption.surveyQuestionId))
        .innerJoin(
            conversationTable,
            and(
                eq(conversationTable.id, conversationId),
                or(
                    activityOptions.size
                        ? and(
                              eq(prompt.conversationId, conversationTable.id),
                              eq(
                                  storedOption.slugId,
                                  sql`ANY(${sql.param([...activityOptions])}::text[])`,
                              ),
                          )
                        : undefined,
                    projectOptions.size
                        ? and(
                              eq(prompt.projectId, conversationTable.projectId),
                              eq(
                                  storedOption.projectOptionId,
                                  sql`ANY(${sql.param([...projectOptions])}::uuid[])`,
                              ),
                          )
                        : undefined,
                ),
            ),
        )
        .leftJoin(
            area,
            and(eq(area.edition, choice.edition), eq(area.code, choice.code)),
        );
    if (!matches.length) return rows;
    const editions = new Set(matches.map((row) => row.edition));
    const codes = new Set(matches.flatMap((row) => row.place?.ancestors ?? []));
    const parents = codes.size
        ? await db
              .select({ edition: dataset.edition, place: fields })
              .from(dataset)
              .innerJoin(area, areaInDataset)
              .where(
                  and(
                      inArray(dataset.edition, [...editions]),
                      eq(area.code, sql`ANY(${sql.param([...codes])}::text[])`),
                  ),
              )
        : [];
    const names = new Map(
        parents.map(({ edition, place }) => [
            `${edition}/${place.code}`,
            displayArea({ place, language: displayLanguage }),
        ]),
    );
    const paths = new Map<string, GeographicArea[]>();
    for (const match of matches) {
        const key = `${match.projectQuestion ?? match.activityQuestion}/${match.projectOption ?? match.activityOption}`;
        const path: GeographicArea[] = [];
        if (match.place) {
            for (const code of match.place.ancestors) {
                const parent = names.get(`${match.edition}/${code}`);
                if (!parent) throw new Error("Missing geographic parent");
                path.push(parent);
            }
            path.push(
                displayArea({ place: match.place, language: displayLanguage }),
            );
        }
        paths.set(key, path);
    }
    return rows.map((row) => {
        const geographicPath = paths.get(`${row.questionId}/${row.optionId}`);
        return geographicPath
            ? {
                  ...row,
                  option: geographicPath.at(-1)?.name ?? row.option,
                  geographicPath,
              }
            : row;
    });
}

export async function readGeography({
    db,
    displayLanguage = "en",
    input,
}: {
    db: ReplicaDatabase;
    displayLanguage?: SupportedDisplayLanguageCodes;
    input: GeographyRequest;
}): Promise<GeographyResponse> {
    const requestedEdition = input.answers?.edition ?? input.edition;
    const releases = await db
        .select({ edition: dataset.edition, revision: dataset.revision })
        .from(dataset)
        .where(
            and(
                isNotNull(dataset.publishedAt),
                requestedEdition
                    ? eq(dataset.edition, requestedEdition)
                    : undefined,
            ),
        )
        .orderBy(desc(dataset.publishedAt), asc(dataset.edition))
        .limit(1);
    const release = releases.at(0);
    if (!release) throw httpErrors.notFound("Geographic dataset unavailable");
    const { edition } = release;
    const sameEdition =
        release.revision === null
            ? eq(area.edition, edition)
            : areaAtRevision(release.revision);
    if (input.search !== undefined || input.answers || input.selected) {
        const search = geographicSearchText(input.search ?? "").replace(
            /[\\_%]/g,
            "\\$&",
        );
        const terms = search
            .split(/[,，、]+/)
            .map((part) => part.trim())
            .filter(Boolean);
        const pageSize = input.answers ? 40 : search ? 100 : 400;
        const offset = input.offset ?? 0;
        const [firstTerm] = terms;
        const exactName = firstTerm && like(area.search, `%\n${firstTerm}\n%`);
        const nameMatch =
            exactName && or(exactName, like(area.search, `${firstTerm}%`));
        const areas = await db
            .select(fields)
            .from(area)
            .where(
                and(
                    sameEdition,
                    input.answers ? answerScope(input.answers) : undefined,
                    or(
                        input.selected && (terms.length || !input.answers)
                            ? eq(area.code, input.selected)
                            : undefined,
                        terms.length
                            ? and(
                                  ...terms.map((term) =>
                                      like(area.search, `%${term}%`),
                                  ),
                              )
                            : input.answers
                              ? undefined
                              : inArray(area.level, ["region", "country"]),
                    ),
                ),
            )
            .orderBy(
                ...(input.selected
                    ? [desc(eq(area.code, input.selected))]
                    : []),
                ...(exactName && nameMatch
                    ? [
                          desc(like(area.search, `${search}\n%`)),
                          desc(exactName),
                          desc(nameMatch),
                      ]
                    : []),
                desc(inArray(area.level, ["country", "region"])),
                desc(eq(area.level, "subdivision")),
                desc(eq(area.level, "district")),
                asc(area.name),
                asc(area.code),
            )
            .offset(offset)
            .limit(pageSize + 1);
        return {
            edition,
            coverage: [],
            levels: [],
            areas: areas
                .slice(0, pageSize)
                .map((place) =>
                    displayArea({ place, language: displayLanguage }),
                ),
            nextOffset: areas.length > pageSize ? offset + pageSize : undefined,
            defaultLevel: "country",
            mappings: [],
        };
    }

    const roots = input.coverage;
    const selectedAreas = roots.length
        ? await db
              .select(fields)
              .from(area)
              .where(and(sameEdition, inArray(area.code, roots)))
              .orderBy(asc(area.code))
        : [];
    const coverage = selectedAreas.map((place) =>
        displayArea({ place, language: displayLanguage }),
    );
    if (
        coverage.length !== roots.length ||
        coverage.some(({ ancestors }) =>
            ancestors.some((code) => roots.includes(code)),
        )
    ) {
        throw httpErrors.badRequest("Invalid geographic coverage");
    }
    const regions = coverage
        .filter((root) => root.level === "region")
        .map((root) => root.code);
    const countries =
        !roots.length || regions.length
            ? await db
                  .select(fields)
                  .from(area)
                  .where(
                      and(
                          sameEdition,
                          eq(area.level, "country"),
                          regions.length
                              ? arrayOverlaps(area.ancestors, regions)
                              : undefined,
                      ),
                  )
                  .orderBy(asc(area.code))
            : [];
    const targets = [
        ...countries.map((place) =>
            displayArea({ place, language: displayLanguage }),
        ),
        ...coverage.filter((root) => root.level !== "region"),
    ];
    const available = await db
        .select({
            level: area.level,
            ancestors: area.ancestors,
            total: count(),
        })
        .from(area)
        .where(
            and(
                sameEdition,
                roots.length ? arrayOverlaps(area.ancestors, roots) : undefined,
            ),
        )
        .groupBy(area.level, area.ancestors);
    const children = new Map<string, Set<GeographicLevel>>();
    const subdivisions = new Map<string, number>();
    for (const row of available) {
        const parent = row.ancestors.at(-1);
        if (row.level === "subdivision" && parent)
            subdivisions.set(parent, row.total);
        for (const code of row.ancestors) {
            const levels = children.get(code) ?? new Set<GeographicLevel>();
            levels.add(row.level);
            children.set(code, levels);
        }
    }
    for (const level of ["district", "municipality"] as const) {
        const covered = new Map<string, Set<string>>();
        for (const row of available) {
            if (row.level !== level) continue;
            const country = row.ancestors.find((code) =>
                subdivisions.has(code),
            );
            if (!country) continue;
            const subdivision = row.ancestors.at(
                row.ancestors.indexOf(country) + 1,
            );
            if (!subdivision) continue;
            const ids = covered.get(country) ?? new Set<string>();
            ids.add(subdivision);
            covered.set(country, ids);
        }
        for (const [country, total] of subdivisions) {
            if (covered.get(country)?.size !== total)
                children.get(country)?.delete(level);
        }
    }
    const choices = targets.map((root) => {
        const descendants = children.get(root.code);
        const levels = geographicLevels.filter(
            (level) =>
                descendants?.has(level) === true ||
                (level === root.level &&
                    (targets.length > 1 || !descendants?.size)),
        );
        return { area: root, levels };
    });
    const single = choices.length === 1 && !regions.length;
    const levels = single
        ? choices[0].levels
        : geographicLevels.filter((level) =>
              level === "region"
                  ? !roots.length
                  : choices.every((row) =>
                        row.levels.some(
                            (candidate) =>
                                geographicLevels.indexOf(candidate) <=
                                geographicLevels.indexOf(level),
                        ),
                    ),
          );
    const defaultLevel = !roots.length ? "country" : (levels[0] ?? "country");
    const level =
        input.level && levels.includes(input.level)
            ? input.level
            : defaultLevel;
    const overrides = new Map(
        input.overrides?.map((row) => [row.code, row.level]),
    );
    const custom: NonNullable<SurveyGeography["overrides"]> = [];
    const mappings =
        level === "region"
            ? []
            : choices.map((row) => {
                  const requested = overrides.get(row.area.code);
                  const automatic =
                      row.levels.findLast(
                          (candidate) =>
                              geographicLevels.indexOf(candidate) <=
                              geographicLevels.indexOf(level),
                      ) ?? row.levels[0];
                  const chosen =
                      requested && row.levels.includes(requested)
                          ? requested
                          : automatic;
                  if (chosen !== automatic)
                      custom.push({ code: row.area.code, level: chosen });
                  return {
                      ...row,
                      level: chosen,
                      adapted: chosen === automatic && chosen !== level,
                  };
              });
    const resolved =
        level === "region"
            ? []
            : mappings.map((row) => ({
                  code: row.area.code,
                  level: row.level,
              }));
    const configuration = levels.includes(level)
        ? {
              edition,
              coverage: roots,
              level,
              resolved,
              overrides: custom.length ? custom : undefined,
              outside: false,
          }
        : undefined;
    return {
        edition,
        coverage,
        levels,
        defaultLevel,
        mappings,
        configuration,
        areas: [],
    };
}

export function answerScope(spec: SurveyGeography) {
    const { resolved } = spec;
    if (!resolved) throw httpErrors.badRequest("Missing geographic levels");
    if (!resolved.length && spec.level === "region" && !spec.coverage.length)
        return eq(area.level, "region");
    const conditions = geographicLevels.flatMap((level) => {
        const codes = resolved
            .filter((row) => row.level === level)
            .map((row) => row.code);
        return codes.length
            ? [
                  and(
                      eq(area.level, level),
                      or(
                          inArray(area.code, codes),
                          arrayOverlaps(area.ancestors, codes),
                      ),
                  ),
              ]
            : [];
    });
    if (!conditions.length)
        throw httpErrors.badRequest("Invalid geographic levels");
    return or(...conditions);
}

export async function validateGeographicQuestion({
    db,
    question,
}: {
    db: PostgresJsDatabase;
    question: SurveyQuestionConfig;
}) {
    const { constraints, choiceDisplay, options } = question;
    const spec = constraints.geography;
    if (!spec) return;
    if (
        !spec.resolved ||
        options.length ||
        spec.outside !== Boolean(spec.outsideLabel) ||
        (spec.outside && !spec.coverage.length) ||
        choiceDisplay !== "dropdown" ||
        constraints.multiple ||
        constraints.minSelections !== 1 ||
        constraints.maxSelections !== 1
    )
        throw httpErrors.badRequest("Invalid geographic configuration");
    const { configuration } = await readGeography({ db, input: spec });
    const overrideCodes = new Set(spec.overrides?.map(({ code }) => code));
    const persistedOverrides = overrideCodes.size
        ? configuration?.resolved?.filter(({ code }) => overrideCodes.has(code))
        : undefined;
    if (
        configuration?.level !== spec.level ||
        JSON.stringify(spec.resolved) !==
            JSON.stringify(configuration.resolved) ||
        JSON.stringify(spec.overrides) !== JSON.stringify(persistedOverrides)
    )
        throw httpErrors.badRequest("Invalid geographic levels");
}
