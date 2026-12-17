FROM python:3.13-slim-trixie AS build
COPY --from=ghcr.io/astral-sh/uv:0.13.4 /uv /usr/local/bin/uv
WORKDIR /app
COPY services/export-worker/pyproject.toml services/export-worker/uv.lock services/export-worker/COPYING ./
RUN uv sync --frozen --no-dev --no-install-project
COPY services/export-worker/src ./src
RUN uv sync --frozen --no-dev --no-editable

FROM python:3.13-slim-trixie
WORKDIR /app
COPY --from=build /app/.venv .venv
USER 65534:65534
STOPSIGNAL SIGTERM
CMD ["/app/.venv/bin/python", "-m", "export_worker"]
