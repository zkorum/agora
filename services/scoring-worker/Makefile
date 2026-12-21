IMAGE ?= quay.io/zkorum/agora-scoring-worker
TAG ?= latest
GPU_TAG ?= gpu
TAG_ARG := $(or $(word 2,$(MAKECMDGOALS)),$(TAG))
GPU_TAG_ARG := $(or $(word 2,$(MAKECMDGOALS)),$(GPU_TAG))
NO_CACHE ?= 0
NO_CACHE_FLAG := $(if $(filter 1,$(NO_CACHE)),--no-cache)

all: dev

dev:
	uv run python -m scoring_worker.worker

test:
	uv run --extra dev pytest -v

lint:
	$(MAKE) -C ../.. check-soft-deletes
	uv run --extra dev ruff check

typecheck:
	uv run --extra dev basedpyright

image-buildx:
	docker buildx build --pull $(NO_CACHE_FLAG) --platform linux/amd64 --build-arg PIP_INSTALL_TARGET=. -t $(IMAGE):$(TAG_ARG) -f Dockerfile ../..

image-buildx-gpu:
	docker buildx build --pull $(NO_CACHE_FLAG) --platform linux/amd64 --build-arg "PIP_INSTALL_TARGET=.[gpu]" -t $(IMAGE):$(GPU_TAG_ARG) -f Dockerfile ../..

image-push:
	docker push $(IMAGE):$(TAG_ARG)

image-push-gpu:
	docker push $(IMAGE):$(GPU_TAG_ARG)

%:
	@:
