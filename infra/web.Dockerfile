# syntax=docker/dockerfile:1
# Build from the repository root:
#   docker build -f infra/web.Dockerfile -t soft-culture-web .
#
# The two NEXT_PUBLIC_ values are baked into the pages at build time, so they
# are build arguments rather than settings read when the container starts.

FROM node:24-bookworm-slim AS build
WORKDIR /repo

COPY package.json package-lock.json ./
COPY packages/shared/package.json packages/shared/
COPY apps/web/package.json apps/web/
RUN npm ci --ignore-scripts --workspace @sc/web --workspace @sc/shared

COPY packages/shared/tsconfig.json packages/shared/tsconfig.build.json packages/shared/
COPY packages/shared/src packages/shared/src
RUN npm run build --workspace @sc/shared

ARG NEXT_PUBLIC_SITE_URL
ARG NEXT_PUBLIC_API_URL
ENV NEXT_PUBLIC_SITE_URL=$NEXT_PUBLIC_SITE_URL
ENV NEXT_PUBLIC_API_URL=$NEXT_PUBLIC_API_URL
ENV NODE_ENV=production

COPY apps/web/tsconfig.json apps/web/next.config.ts apps/web/postcss.config.mjs apps/web/
COPY apps/web/public apps/web/public
COPY apps/web/src apps/web/src
RUN npm run build --workspace @sc/web


FROM node:24-bookworm-slim
ENV NODE_ENV=production
ENV PORT=3000
ENV HOSTNAME=0.0.0.0
WORKDIR /app

# The standalone build carries exactly the modules the server actually needs.
COPY --from=build /repo/apps/web/.next/standalone ./
COPY --from=build /repo/apps/web/.next/static ./apps/web/.next/static
# The hero frames and the photographs. Served with immutable cache headers.
COPY --from=build /repo/apps/web/public ./apps/web/public

USER node
EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s \
  CMD ["node", "-e", "fetch(`http://127.0.0.1:${process.env.PORT}/`).then((r) => { if (!r.ok) process.exitCode = 1; })"]
CMD ["node", "apps/web/server.js"]
