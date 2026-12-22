# Geographic reference data

Agora adapts [Overture Maps Foundation Divisions](https://docs.overturemaps.org/attribution/)
by selecting areas, grouping them into levels and world regions, and building
localized labels, ancestor paths and search aliases. The reference directory
is available under the [Open Database License 1.0](https://opendatacommons.org/licenses/odbl/1-0/).

- © [OpenStreetMap contributors](https://www.openstreetmap.org/copyright), ODbL 1.0.
- [geoBoundaries](https://www.geoboundaries.org/),
  [Esri Community Maps contributors](https://communitymaps.arcgis.com/home/) and
  [Land Information New Zealand (LINZ)](https://www.linz.govt.nz/),
  [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/).

## Download an edition

Find `geography-<edition>.ndjson.gz` and its `.json` manifest in
[Agora's geographic releases](https://github.com/zkorum/agora-geography/releases)
under the tag `geography-<edition>`.
The edition is the directory identifier in the geographic hierarchy of a survey export.
After decompression, the first line contains the manifest and each subsequent
line contains one reference area. To verify the edition, compute SHA-256 over
the area lines in file order, excluding line breaks and the manifest.

The directory contains no survey questions, selections or participant records.
The reference-data licenses grant no rights over those records.
See the [import and packaging instructions](https://github.com/zkorum/agora/blob/HEAD/services/api/README.md#survey-geography-on-ec2)
and [transformation code](https://github.com/zkorum/agora/blob/HEAD/services/api/scripts/geography.ts).
