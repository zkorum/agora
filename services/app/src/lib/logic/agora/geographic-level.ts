import * as m from "#lib/paraglide/messages.js";

import type {
  GeographicArea,
  GeographicLevel,
} from "../../../../../shared/src/surveyGeography.js";

export function geographicPresetLabel(level: GeographicLevel) {
  if (level === "subdivision") return m.survey_geo_regional();
  if (level === "district") return m.survey_geo_intermediate();
  return geographicLevelLabel(level);
}

const overtureCountries = new Map([
  ["6fc195b5-361b-487d-99a9-debff18b67c7", "FR"],
  ["6dd0e3d7-b16a-4d38-bffd-9f7e17627b40", "BR"],
  ["f39eb4af-5206-481b-b19e-bd784ded3f05", "US"],
  ["09390dc5-7b5d-4629-b685-199db3b96520", "KG"],
  ["d5654a87-5adf-42b3-9ff7-c656797a1776", "CA"],
  ["567d1698-7209-4b94-b7b8-0bc71bde0104", "DE"],
]);

export function geographicAreaLevelLabel({
  area,
  level,
}: {
  area: GeographicArea;
  level: GeographicLevel;
}) {
  const country = [area.code, ...area.ancestors]
    .map((code) => overtureCountries.get(code))
    .find((value) => value !== undefined);
  if (country === "FR") {
    if (level === "subdivision") return m.survey_geo_area_region();
    if (level === "district") return m.survey_geo_department();
    if (level === "municipality") return m.survey_geo_commune();
  }
  if (level === "subdivision" && (country === "BR" || country === "US"))
    return m.survey_geo_state();
  if (level === "district" && country === "US") return m.survey_geo_county();
  if (level === "municipality")
    return country === "KG" ||
      country === "CA" ||
      country === "DE" ||
      country === "US"
      ? m.survey_geo_settlement()
      : m.survey_geo_municipality();
  return geographicLevelLabel(level);
}

export function geographicLevelLabel(level: GeographicLevel) {
  const labels = {
    region: m.survey_geo_region,
    country: m.survey_geo_country,
    subdivision: m.survey_geo_subdivision,
    district: m.survey_geo_district,
    municipality: m.survey_geo_local,
  };
  return labels[level]();
}
