# Licensing and attribution

© 2024 ZKorum SAS <hello@zkorum.com>

Agora's own code uses two licenses. The repository default is the
[GNU Affero General Public License, version 3 only](COPYING) (`AGPL-3.0-only`).
The following four directories use the GNU General Public License, version 3
only (`GPL-3.0-only`):

| GPLv3 code | License text |
| --- | --- |
| SvelteKit application, including the public website | [app/COPYING](services/app/COPYING) |
| Legacy Vue/Quasar application | [agora/COPYING](services/agora/COPYING) |
| Shared TypeScript contracts and utilities | [shared/COPYING](services/shared/COPYING) |
| Shared authentication and browser/API code | [shared-app-api/COPYING](services/shared-app-api/COPYING) |

The AGPLv3 default covers the following [services and packages](services/README.md):

| AGPLv3 code | License text |
| --- | --- |
| API and its worker entry points | [api](services/api/COPYING) |
| Backend libraries | [shared-backend](services/shared-backend/COPYING), [shared-analysis-worker](services/shared-analysis-worker/COPYING), [shared-language](services/shared-language/COPYING) |
| Analysis and ranking | [math-updater](services/math-updater/COPYING), [scoring-worker](services/scoring-worker/COPYING), [credit-voting-worker](services/credit-voting-worker/COPYING) |
| Descriptions and translation | [ai-description-retry-worker](services/ai-description-retry-worker/COPYING), [description-translation-retry-worker](services/description-translation-retry-worker/COPYING), [content-translation-worker](services/content-translation-worker/COPYING) |
| Import, export and cleanup | [import-worker](services/import-worker/COPYING), [export-worker](services/export-worker/COPYING), [deletion-worker](services/deletion-worker/COPYING) |
| Email delivery | [conversation-email-update-worker](services/conversation-email-update-worker/COPYING) |
| Tools and research | [llm](services/llm/COPYING), [load-testing](services/load-testing/COPYING), [x-analyzer](services/x-analyzer/COPYING) |

The GPLv3 applies to the browser applications and the code they share with
the API. Copies synchronized into other services retain their source license.
For the backend, AGPLv3 also requires operators of modified versions to offer
corresponding source to users who interact with those versions over a network.

## Attribution and trademarks

See [AUTHORS](AUTHORS) for contributor attribution. The
[Fiduciary Licensing Agreement (FLA)](https://cla-assistant.io/zkorum/zkorum)
names [ZKorum SAS](https://annuaire-entreprises.data.gouv.fr/entreprise/zkorum-984736173)
as the Trustee.

Third-party code and assets retain their own licenses, including the
[Albert Sans fonts](services/app/src/lib/assets/fonts/albert-sans/OFL.txt).
The [survey geographic reference directory](services/api/scripts/geography/ATTRIBUTION.md)
uses ODbL 1.0 with additional source credits.

ZKORUM and AGORA CITIZEN NETWORK are registered trademarks. The logos,
custom icons and other ZKorum assets are all rights reserved © 2024 ZKorum SAS
<hello@zkorum.com>. These assets cannot be used without written consent from
ZKorum SAS.
