# syntax=docker/dockerfile:1
# Build from the repository root:
#   docker build -f infra/web.Dockerfile -t soft-culture-admin .
#
# NEXT_PUBLIC_API_URL is baked into the pages at build time, so it is a build
# argument rather than a setting read when the container starts.

FROM node:24-bookworm-slim AS build
WORKDIR /repo

COPY package.json package-lock.json ./
COPY packages/shared/package.json packages/shared/
COPY apps/admin/package.json apps/admin/
RUN npm ci --ignore-scripts --workspace @sc/admin --workspace @sc/shared

COPY packages/shared/tsconfig.json packages/shared/tsconfig.build.json packages/shared/
COPY packages/shared/src packages/shared/src
RUN npm run build --workspace @sc/shared

ARG NEXT_PUBLIC_API_URL
ENV NEXT_PUBLIC_API_URL=$NEXT_PUBLIC_API_URL
ENV NODE_ENV=production

COPY apps/admin/tsconfig.json apps/admin/next.config.ts apps/admin/postcss.config.mjs apps/admin/
COPY apps/admin/src apps/admin/src
RUN npm run build --workspace @sc/admin


FROM node:24-bookworm-slim
ENV NODE_ENV=production
ENV PORT=3001
ENV HOSTNAME=0.0.0.0
WORKDIR /app

# The standalone build carries exactly the modules the server actually needs.
COPY --from=build /repo/apps/admin/.next/standalone ./
COPY --from=build /repo/apps/admin/.next/static ./apps/admin/.next/static

USER node
EXPOSE 3001
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s \
  CMD ["node", "-e", "fetch(`http://127.0.0.1:${process.env.PORT}/login`).then((r) => { if (!r.ok) process.exitCode = 1; })"]
CMD ["node", "apps/admin/server.js"]
