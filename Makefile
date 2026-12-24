all: dev

.PHONY: all dev
FRONTEND ?= svelte
ifeq ($(FRONTEND),svelte)
dev: dev-app
DEV_FRONTEND_PORT := 5173
else ifeq ($(FRONTEND),vue)
dev: dev-legacy
DEV_FRONTEND_PORT := 3200
else
$(error FRONTEND must be svelte or vue)
endif

.PHONY: check-architecture check-architecture-app check-architecture-api check-database-loops
check-architecture: check-architecture-app check-architecture-api check-database-loops

check-architecture-app:
	pnpm --dir services/app check:architecture

check-architecture-api:
	pnpm --dir services/api check:architecture

check-database-loops:
	node services/api/scripts/check-database-loops.mjs
	uv run --no-project --python '>=3.13' python scripts/check_database_loops.py

check-soft-deletes:
	pnpm --dir services/api check:soft-deletes

.PHONY: sim sim-empty sim-check sim-load
sim:
	pnpm --dir services/load-testing sim
sim-empty:
	node services/load-testing/tools/simulation/run.ts empty
sim-check:
	pnpm --dir services/load-testing sim:check
sim-load:
	pnpm --dir services/load-testing sim:load

LOG_RUNNER := node scripts/dev-log-runner.mjs
OPENAPI_GENERATOR_IMAGE := openapitools/openapi-generator-cli:v7.24.0
LOAD_TEST_CONVERSATIONS := $(or $(CONVERSATION_SLUG_IDS),$(conversations))
CONTENT_TRANSLATION_WORKER_DEV_SCENARIO ?= simulated-success
CONVERSATION_EMAIL_UPDATE_WORKER_DEV_SCENARIO ?= simulated-success
GATHERING_TO_POLIS_DEV_SCENARIO ?= success

PYTHON_TYPECHECK_PATTERNS := \
	services/shared-language/src/**/*.py \
	services/shared-analysis-worker/src/**/*.py \
	services/shared-analysis-worker/tests/**/*.py \
	services/math-updater/src/**/*.py \
	services/ai-description-retry-worker/src/**/*.py \
	services/description-translation-retry-worker/src/**/*.py \
	services/content-translation-worker/src/**/*.py \
	services/import-worker/src/**/*.py \
	services/import-worker/tests/**/*.py \
	services/scoring-worker/src/**/*.py \
	services/scoring-worker/tests/**/*.py \
	services/credit-voting-worker/src/**/*.py \
	services/credit-voting-worker/tests/**/*.py \
	services/*/pyproject.toml

.PHONY: db-info
db-info:
	pnpm --dir services/api run db:info

.PHONY: geography-prepare geography-check geography-import geography-status geography-source-check geography-package
geography-prepare geography-check geography-import geography-status:
	pnpm --dir services/api run geography:$(patsubst geography-%,%,$@)

geography-source-check geography-package:
	pnpm --dir services/api exec tsx scripts/geography/build.ts $(patsubst geography-%,%,$@)

.PHONY: generate generate-svelte generate-axios
generate: generate-axios generate-svelte

generate-svelte:
	pnpm --dir services/app run generate:api

generate-axios:
	docker run --rm \
		-v ${PWD}:/local $(OPENAPI_GENERATOR_IMAGE) generate \
		-i /local/services/api/openapi-zkorum.json \
		-g typescript-axios \
		--global-property apiDocs=false,modelDocs=false \
		-o /local/services/agora/src/api
	docker run --rm \
		-v ${PWD}:/local $(OPENAPI_GENERATOR_IMAGE) generate \
		-i /local/services/api/openapi-zkorum.json \
		-g typescript-axios \
		--global-property apiDocs=false,modelDocs=false \
		-o /local/services/load-testing/src/api

sync: sync-all sync-app-api sync-ts-backend sync-python-artifacts sync-api-test-db-fixtures

sync-all:
	cd services/shared && pnpm run sync

sync-app-api:
	cd services/shared-app-api && pnpm run sync

# Explicit TypeScript consumers receive generated copies from the canonical
# services/shared-backend/src source tree.
sync-ts-backend:
	cd services/shared-backend && pnpm run sync

# Backward-compatible alias for existing scripts and documentation.
sync-backend: sync-ts-backend

dev-sync:
	$(LOG_RUNNER) --service shared -- $(MAKE) dev-sync-raw

dev-sync-raw:
	watchman-make -p 'services/shared/src/**/*.ts' -t sync \
		-p 'services/shared/src/**/*.vue' -t sync-all

dev-sync-app-api:
	$(LOG_RUNNER) --service shared-app-api -- $(MAKE) dev-sync-app-api-raw

dev-sync-app-api-raw:
	watchman-make -p 'services/shared-app-api/src/**/*.ts' -t sync-app-api

dev-sync-ts-backend:
	$(LOG_RUNNER) --service shared-backend -- $(MAKE) dev-sync-ts-backend-raw

dev-sync-ts-backend-raw:
	watchman-make -p 'services/shared-backend/src/**/*.ts' 'services/shared-backend/src/**/*.vue' 'services/shared-backend/src/email/**/*.mjs' 'services/shared-backend/src/email/**/*.json' -t sync-ts-backend

# Backward-compatible alias for existing scripts and documentation.
dev-sync-backend: dev-sync-ts-backend

sync-python-artifacts: sync-python-models sync-python-shared-types sync-import-worker-contracts sync-python-logging

.PHONY: sync-python-logging
sync-python-logging:
	@set -e; for service in export-worker import-worker scoring-worker content-translation-worker; do \
		package=$$(echo "$$service" | tr - _); \
		{ echo '# Generated from shared-analysis-worker/diagnostics.py. Run make sync-python-logging.'; \
		  cat services/shared-analysis-worker/src/agora_analysis_worker_shared/diagnostics.py; \
		} > "services/$$service/src/$$package/generated_diagnostics.py"; \
	done

sync-python-models: sync-ts-backend
	set -eu; \
	cd services/api; \
	schema_sql=$$(mktemp "$${TMPDIR:-/tmp}/agora-schema.XXXXXX"); \
	trap 'rm -f "$$schema_sql"' 0; \
	trap 'exit 1' HUP INT TERM; \
	npx drizzle-kit export > "$$schema_sql"; \
	npx tsx scripts/sync-schema-cli.ts \
		--service export-worker \
		--schema-ts ../shared-backend/src/schema.ts \
		--sql "$$schema_sql" \
		--output ../export-worker/src/export_worker/generated_models.py; \
	npx tsx scripts/sync-schema-cli.ts \
		--service scoring-worker \
		--schema-ts ../shared-backend/src/schema.ts \
		--sql "$$schema_sql" \
		--output ../scoring-worker/src/scoring_worker/generated_models.py; \
	npx tsx scripts/sync-schema-cli.ts \
		--service shared-analysis-worker \
		--schema-ts ../shared-backend/src/schema.ts \
		--sql "$$schema_sql" \
		--output ../shared-analysis-worker/src/agora_analysis_worker_shared/generated_models.py; \
	npx tsx scripts/sync-schema-cli.ts \
		--service import-worker \
		--schema-ts ../shared-backend/src/schema.ts \
		--sql "$$schema_sql" \
		--output ../import-worker/src/import_worker/generated_models.py; \
	npx tsx scripts/sync-schema-cli.ts \
		--service content-translation-worker \
		--schema-ts ../shared-backend/src/schema.ts \
		--sql "$$schema_sql" \
		--output ../content-translation-worker/src/content_translation_worker/generated_models.py; \
	npx tsx scripts/sync-schema-cli.ts \
		--service credit-voting-worker \
		--schema-ts ../shared-backend/src/schema.ts \
		--sql "$$schema_sql" \
		--output ../credit-voting-worker/src/credit_voting_worker/generated_models.py; \
	npx tsx scripts/sync-qv-rules-cli.ts \
		--source ../shared/src/utils/qv.ts \
		--output ../credit-voting-worker/src/credit_voting_worker/generated_rules.py

sync-api-test-db-fixtures: sync-ts-backend
	set -eu; \
	cd services/api; \
	schema_sql=$$(mktemp "$${TMPDIR:-/tmp}/agora-schema.XXXXXX"); \
	trap 'rm -f "$$schema_sql"' 0; \
	trap 'exit 1' HUP INT TERM; \
	npx drizzle-kit export > "$$schema_sql"; \
	npx tsx scripts/sync-api-test-schema-fixtures-cli.ts \
		--sql "$$schema_sql" \
		--config tests/fixtures/db/schema-fixtures.json \
		--output-dir tests/fixtures/db

dev-credit-voting-worker:
	$(LOG_RUNNER) --service credit-voting-worker -- $(MAKE) dev-credit-voting-worker-raw

dev-credit-voting-worker-raw:
	cd services/credit-voting-worker && uv run python -m credit_voting_worker

sync-python-shared-types:
	cd services/api && npx tsx scripts/sync-python-shared-cli.ts \
		--shared-src ../shared/src \
		--output ../shared-analysis-worker/src/agora_analysis_worker_shared/generated_shared_types.py
	cd services/api && npx tsx scripts/sync-python-shared-cli.ts \
		--shared-src ../shared/src \
		--output ../import-worker/src/import_worker/generated_shared_types.py

sync-import-worker-contracts:
	cd services/api && npx tsx scripts/export-import-worker-contract-schema.ts /tmp/agora-import-worker-contract.schema.json
	cd services/import-worker && uv run --extra dev datamodel-codegen \
		--input /tmp/agora-import-worker-contract.schema.json \
		--input-file-type jsonschema \
		--output src/import_worker/generated_import_contracts.py \
		--output-model-type pydantic_v2.BaseModel \
		--target-python-version 3.13 \
		--target-pydantic-version 2.11 \
		--use-standard-collections \
		--use-union-operator \
		--snake-case-field \
		--field-constraints \
		--reuse-model \
		--collapse-root-models \
		--use-default \
		--strict-nullable \
		--allow-population-by-field-name \
		--disable-timestamp \
		--formatters ruff-format ruff-check

# Backward-compatible alias for existing scripts/docs.
sync-python-shared: sync-python-shared-types sync-import-worker-contracts

typecheck-python:
	cd services/shared-analysis-worker && uv run --extra dev basedpyright ../shared-language/src
	cd services/shared-analysis-worker && uv run --extra dev basedpyright
	cd services/math-updater && uv run --extra dev basedpyright
	cd services/ai-description-retry-worker && uv run --extra dev basedpyright
	cd services/description-translation-retry-worker && uv run --extra dev basedpyright
	cd services/content-translation-worker && uv run --extra dev basedpyright
	cd services/import-worker && uv run --extra dev basedpyright
	cd services/scoring-worker && uv run --extra dev basedpyright
	cd services/credit-voting-worker && uv run --extra dev basedpyright

dev-typecheck-python:
	$(LOG_RUNNER) --service python-typecheck -- $(MAKE) dev-typecheck-python-raw

dev-typecheck-python-raw:
	watchman-make $(foreach pattern,$(PYTHON_TYPECHECK_PATTERNS),-p '$(pattern)') -t typecheck-python

dev-generate:
	$(LOG_RUNNER) --service openapi -- $(MAKE) dev-generate-raw

dev-generate-raw:
	watchman-make -p 'services/api/openapi-zkorum.json' -t generate-axios \
		-p 'services/api/openapi-zkorum.json' 'services/app/openapi-ts.config.ts' -t generate-svelte

load-test-scenario1: export FRONTEND_BASE_URL ?= http://localhost:$(DEV_FRONTEND_PORT)
load-test-scenario1:
ifeq ($(strip $(LOAD_TEST_CONVERSATIONS)),)
	$(error CONVERSATION_SLUG_IDS is required. Usage: make load-test-scenario1 CONVERSATION_SLUG_IDS=slug1,slug2)
endif
	services/load-testing/scripts/run-scenario1-with-monitoring.sh "$(LOAD_TEST_CONVERSATIONS)"

load-test-scenario2:
ifeq ($(strip $(LOAD_TEST_CONVERSATIONS)),)
	$(error CONVERSATION_SLUG_IDS is required. Usage: make load-test-scenario2 CONVERSATION_SLUG_IDS=slug1,slug2)
endif
	services/load-testing/scripts/run-scenario2-with-monitoring.sh "$(LOAD_TEST_CONVERSATIONS)"

prepare-ranking-monitoring:
	node --experimental-strip-types scripts/ranking-performance.mjs prepare

load-test-scenario2-performance:
ifeq ($(strip $(LOAD_TEST_CONVERSATIONS)),)
	$(error CONVERSATION_SLUG_IDS is required)
endif
	CONVERSATION_SLUG_IDS="$(LOAD_TEST_CONVERSATIONS)" K6_OUT=experimental-prometheus-rw \
		RANKING_COOLDOWN_SECONDS="$${RANKING_COOLDOWN_SECONDS:-0}" \
		K6_PROMETHEUS_RW_SERVER_URL="$${K6_PROMETHEUS_RW_SERVER_URL:-http://localhost:9090/api/v1/write}" \
		K6_PROMETHEUS_RW_TREND_AS_NATIVE_HISTOGRAM=true \
		$(LOG_RUNNER) --service load-testing-solidago -- node --experimental-strip-types scripts/ranking-performance.mjs run

.PHONY: dev-app dev-app-raw dev-legacy dev-legacy-raw dev-landing dev-landing-raw
dev-app:
	$(LOG_RUNNER) --service app -- $(MAKE) dev-app-raw

dev-app-raw:
	cd services/app && pnpm dev --strictPort

dev-legacy:
	$(LOG_RUNNER) --service agora -- $(MAKE) dev-legacy-raw

dev-legacy-raw:
	cd services/agora && pnpm dev

# Existing SvelteKit launch scripts can keep using the old name.
dev-landing: dev-app
dev-landing-raw: dev-app-raw

dev-api:
	$(LOG_RUNNER) --service api -- $(MAKE) dev-api-raw

dev-api-raw:
	cd services/api && \
		NODE_ENV=development \
		CONVERSATION_EMAIL_UPDATE_SITE_BASE_URL="http://localhost:$(DEV_FRONTEND_PORT)" \
		GATHERING_TO_POLIS_PROVIDER=simulated \
		CONVERSATION_EMAIL_UPDATES_ENABLED=true \
		CONVERSATION_EMAIL_UPDATES_KILL_SWITCH=false \
		CONVERSATION_EMAIL_UPDATE_SNS_SIMULATOR_ENABLED=true \
		pnpm start:dev

dev-gathering-to-polis-worker:
	$(LOG_RUNNER) --service gathering-to-polis-worker -- $(MAKE) dev-gathering-to-polis-worker-raw

dev-gathering-to-polis-worker-raw:
	cd services/api && NODE_ENV=development AGORA_DEV_MODE=true GATHERING_TO_POLIS_PROVIDER=simulated \
		GATHERING_TO_POLIS_SCENARIO="$(or $(SCENARIO),$(GATHERING_TO_POLIS_DEV_SCENARIO))" pnpm dev:gathering-to-polis-worker

dev-conversation-email-update-worker:
	$(LOG_RUNNER) --service conversation-email-update-worker -- $(MAKE) dev-conversation-email-update-worker-scenario-raw SCENARIO="$(CONVERSATION_EMAIL_UPDATE_WORKER_DEV_SCENARIO)"

dev-conversation-email-update-worker-raw dev-conversation-email-update-worker-scenario-raw dev-conversation-email-update-worker-exercise: export AGORA_DEV_FRONTEND_PORT := $(DEV_FRONTEND_PORT)
dev-conversation-email-update-worker-raw:
	scripts/run-worker-scenario.sh conversation-email-update-worker "$(CONVERSATION_EMAIL_UPDATE_WORKER_DEV_SCENARIO)"

dev-conversation-email-update-worker-scenario:
	$(LOG_RUNNER) --service conversation-email-update-worker -- $(MAKE) dev-conversation-email-update-worker-scenario-raw

dev-conversation-email-update-worker-scenario-raw:
	scripts/run-worker-scenario.sh conversation-email-update-worker "$(or $(SCENARIO),$(CONVERSATION_EMAIL_UPDATE_WORKER_DEV_SCENARIO))"

dev-conversation-email-update-worker-exercise:
	cd services/conversation-email-update-worker && pnpm dev:exercise $(COMMAND)

dev-math-updater:
	$(LOG_RUNNER) --service math-updater -- $(MAKE) dev-math-updater-raw

dev-math-updater-raw:
	cd services/math-updater && AGORA_DEV_MODE=true PYTHONUNBUFFERED=1 $(MAKE) dev

dev-math-updater-scenario:
	$(LOG_RUNNER) --service math-updater -- $(MAKE) dev-math-updater-scenario-raw

dev-math-updater-scenario-raw:
	scripts/run-worker-scenario.sh math-updater "$(SCENARIO)"

dev-ai-description-retry-worker:
	$(LOG_RUNNER) --service ai-description-retry-worker -- $(MAKE) dev-ai-description-retry-worker-raw

dev-ai-description-retry-worker-raw:
	cd services/ai-description-retry-worker && $(MAKE) dev

dev-ai-description-retry-worker-scenario:
	$(LOG_RUNNER) --service ai-description-retry-worker -- $(MAKE) dev-ai-description-retry-worker-scenario-raw

dev-ai-description-retry-worker-scenario-raw:
	scripts/run-worker-scenario.sh ai-description-retry-worker "$(SCENARIO)"

dev-ai-description-worker: dev-ai-description-retry-worker

dev-description-translation-retry-worker:
	$(LOG_RUNNER) --service description-translation-retry-worker -- $(MAKE) dev-description-translation-retry-worker-raw

dev-description-translation-retry-worker-raw:
	cd services/description-translation-retry-worker && $(MAKE) dev

dev-description-translation-retry-worker-scenario:
	$(LOG_RUNNER) --service description-translation-retry-worker -- $(MAKE) dev-description-translation-retry-worker-scenario-raw

dev-description-translation-retry-worker-scenario-raw:
	scripts/run-worker-scenario.sh description-translation-retry-worker "$(SCENARIO)"

dev-description-translation-worker: dev-description-translation-retry-worker

dev-content-translation-worker:
	$(LOG_RUNNER) --service content-translation-worker -- $(MAKE) dev-content-translation-worker-scenario-raw SCENARIO="$(CONTENT_TRANSLATION_WORKER_DEV_SCENARIO)"

dev-content-translation-worker-raw:
	cd services/content-translation-worker && $(MAKE) dev

dev-content-translation-worker-scenario:
	$(LOG_RUNNER) --service content-translation-worker -- $(MAKE) dev-content-translation-worker-scenario-raw

dev-content-translation-worker-scenario-raw:
	scripts/run-worker-scenario.sh content-translation-worker "$(or $(SCENARIO),$(CONTENT_TRANSLATION_WORKER_DEV_SCENARIO))"

dev-export-worker:
	$(LOG_RUNNER) --service export-worker -- $(MAKE) dev-export-worker-raw

dev-export-worker-raw:
	cd services/export-worker && uv run --locked python -m export_worker

dev-import-worker:
	$(LOG_RUNNER) --service import-worker -- $(MAKE) dev-import-worker-raw

dev-import-worker-raw:
	cd services/import-worker && PYTHONUNBUFFERED=1 $(MAKE) dev

dev-x-analyzer:
	$(LOG_RUNNER) --service x-analyzer -- $(MAKE) dev-x-analyzer-raw

dev-x-analyzer-raw:
	cd services/x-analyzer && pnpm start:dev

dev-scoring-worker:
	$(LOG_RUNNER) --service scoring-worker -- $(MAKE) dev-scoring-worker-raw

dev-scoring-worker-raw:
	cd services/scoring-worker && PYTHONUNBUFFERED=1 uv run python -m scoring_worker.worker

logs:
	node scripts/dev-logs.mjs list

logs-tail:
	node scripts/dev-logs.mjs tail --service "$(service)"

logs-clean:
	node scripts/dev-logs.mjs clean
