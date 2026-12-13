# ---- Dependencies ----
FROM node:26.13.1-alpine AS deps
WORKDIR /app
RUN apk add --no-cache 'ca-certificates>=20261020-r0' python3 make g++
RUN npm install --global pnpm@12.4.1
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
RUN pnpm install --frozen-lockfile --prod

# ---- Build ----
FROM node:26.13.1-alpine AS build
WORKDIR /app
RUN apk add --no-cache 'ca-certificates>=20261020-r0' python3 make g++
RUN npm install --global pnpm@12.4.1
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
RUN pnpm install --frozen-lockfile
COPY tsconfig.json tsconfig.build.json ./
COPY assertProductionBuild.mjs ./
COPY src ./src
RUN pnpm build && rm -rf dist/devExercise

# ---- Production ----
FROM node:26.13.1-alpine
RUN apk add --no-cache 'ca-certificates>=20261020-r0' tini
WORKDIR /app
COPY --from=deps /app/node_modules ./node_modules
COPY --from=build /app/dist ./dist
COPY package.json ./
RUN chown -R node:node /app
USER node
# Load the actual entry point with production dependencies. Only the release
# guard (not a missing module or native binding) should reject this startup.
RUN if output=$(NODE_ENV=production CONVERSATION_EMAIL_UPDATE_PROVIDER=simulated \
    node --loader esm-module-alias/loader --no-warnings dist/index.js 2>&1); then exit 1; fi && \
    echo "$output" | grep -q 'Error: Release email worker requires production configuration'
STOPSIGNAL SIGTERM
ENTRYPOINT ["tini", "--"]
CMD ["node", "--loader", "esm-module-alias/loader", "--no-warnings", "dist/index.js"]
