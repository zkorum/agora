# Build from the repository root so uv can install both local packages.
FROM python:3.13-slim-trixie AS base
RUN printf 'Acquire::Retries "3";\nAPT::Update::Error-Mode "any";\n' > /etc/apt/apt.conf.d/80-build-network && \
    apt-get update && \
    DEBIAN_FRONTEND=noninteractive apt-get install -y --no-install-recommends ca-certificates tini && \
    dpkg --compare-versions "$(dpkg-query -W -f='${Version}' ca-certificates)" ge 20250419+deb13u1 && \
    rm -rf /var/lib/apt/lists/*

FROM base AS build
COPY --from=ghcr.io/astral-sh/uv:0.13.4 /uv /usr/local/bin/uv
WORKDIR /build/credit-voting-worker
ENV UV_PROJECT_ENVIRONMENT=/opt/venv
COPY services/shared-language/pyproject.toml ../shared-language/
COPY services/shared-analysis-worker/pyproject.toml ../shared-analysis-worker/
COPY services/credit-voting-worker/pyproject.toml services/credit-voting-worker/uv.lock ./
RUN uv sync --locked --no-dev --no-install-local
COPY services/shared-language/src ../shared-language/src
COPY services/shared-analysis-worker/src ../shared-analysis-worker/src
COPY services/credit-voting-worker/src ./src
RUN uv sync --locked --no-dev --no-editable

FROM base
WORKDIR /app
COPY --from=build /opt/venv /opt/venv
ENV PATH="/opt/venv/bin:$PATH" \
    GRPC_DEFAULT_SSL_ROOTS_FILE_PATH="/etc/ssl/certs/ca-certificates.crt"
USER 65534:65534
RUN python -c 'from importlib.util import find_spec; import credit_voting_worker.__main__; assert find_spec("agora_analysis_worker_shared._development") is None'
STOPSIGNAL SIGTERM
ENTRYPOINT ["tini", "--"]
CMD ["python", "-m", "credit_voting_worker"]
