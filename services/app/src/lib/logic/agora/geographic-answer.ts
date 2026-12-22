import type {
  GeographicArea,
  GeographyResponse,
  SurveyGeography,
} from "../../../../../shared/src/surveyGeography.js";

export function geographicCountryCode(area: GeographicArea) {
  if (area.level === "country") return area.code;
  const [first, second] = area.ancestors;
  return /^\d{3}$/.test(first) ? second : first;
}

export function geographicAnswerGroups({
  geography,
  mappings,
}: {
  geography: SurveyGeography;
  mappings: GeographyResponse["mappings"];
}) {
  const areas = new Map(mappings.map(({ area }) => [area.code, area]));
  const groups = new Map<
    string,
    {
      area: GeographicArea;
      resolved: NonNullable<SurveyGeography["resolved"]>;
    }
  >();
  for (const assignment of geography.resolved ?? []) {
    const area = areas.get(assignment.code);
    if (!area) continue;
    const country = geographicCountryCode(area);
    if (!country) continue;
    const group = groups.get(country) ?? { area, resolved: [] };
    group.resolved.push(assignment);
    groups.set(country, group);
  }
  return groups;
}
