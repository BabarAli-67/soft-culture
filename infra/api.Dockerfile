# syntax=docker/dockerfile:1
# Build from the repository root:
#   docker build -f infra/api.Dockerfile -t soft-culture-api .
#
# Files are copied by name, so a local .env can never end up in an image.

FROM node:24-bookworm-slim AS build
WORKDIR /repo

COPY package.json package-lock.json ./
COPY packages/shared/package.json packages/shared/
COPY apps/api/package.json apps/api/
RUN npm ci --ignore-scripts --workspace @sc/api --workspace @sc/shared

COPY packages/shared/tsconfig.json packages/shared/tsconfig.build.json packages/shared/
COPY packages/shared/src packages/shared/src
RUN npm run build --workspace @sc/shared

COPY apps/api/tsconfig.json apps/api/tsconfig.build.json apps/api/nest-cli.json apps/api/prisma.config.ts apps/api/
COPY apps/api/prisma apps/api/prisma
COPY apps/api/src apps/api/src
RUN npm run build --workspace @sc/api

# Keep only what runs. Without --omit=optional, npm also installs the Prisma
# command line and its MySQL driver, which triples the size and adds advisories.
RUN npm ci --ignore-scripts --omit=dev --omit=optional --workspace @sc/api --workspace @sc/shared


FROM node:24-bookworm-slim
ENV NODE_ENV=production
WORKDIR /repo/apps/api

COPY --from=build /repo/node_modules /repo/node_modules
COPY --from=build /repo/packages/shared/package.json /repo/packages/shared/
COPY --from=build /repo/packages/shared/dist /repo/packages/shared/dist
COPY --from=build /repo/apps/api/package.json ./
COPY --from=build /repo/apps/api/dist ./dist

# The files belong to root, so the app cannot change its own code.
USER node
EXPOSE 4000
HEALTHCHECK --interval=30s --timeout=5s --start-period=10s \
  CMD ["node", "-e", "fetch(`http://127.0.0.1:${process.env.PORT ?? 4000}/v1/health`).then((r) => { if (!r.ok) process.exitCode = 1; })"]
CMD ["node", "dist/main.js"]
