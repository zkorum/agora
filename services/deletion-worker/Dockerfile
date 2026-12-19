FROM node:26.15.1-trixie-slim AS base
RUN printf 'Acquire::Retries "3";\nAPT::Update::Error-Mode "any";\n' > /etc/apt/apt.conf.d/80-build-network && \
    apt-get update && \
    DEBIAN_FRONTEND=noninteractive apt-get install -y --no-install-recommends ca-certificates tini && \
    dpkg --compare-versions "$(dpkg-query -W -f='${Version}' ca-certificates)" ge 20250419+deb13u1 && \
    rm -rf /var/lib/apt/lists/*
WORKDIR /app

FROM base AS build
RUN npm install --global pnpm@12.29.0
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
# The service's CLI uses tsx (including tsconfig path resolution) at runtime.
RUN pnpm install --frozen-lockfile
COPY tsconfig.json ./
COPY src ./src
RUN pnpm typecheck

FROM base
COPY --from=build /app ./
COPY run-job.sh ./
ENV NODE_ENV=production TSX_DISABLE_CACHE=1
USER node
RUN node --import tsx --input-type=module -e "await import('./src/surveyChoicesSweep.ts'); await import('./src/abuseReportRetention.ts'); await import('./src/shared-backend/accountPurgeEligibility.ts')"
ENTRYPOINT ["tini", "--", "sh", "/app/run-job.sh"]
