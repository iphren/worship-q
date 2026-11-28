# Builds the link router's files without Node on the host. From the repository root:
#   docker build -f apps/router/Dockerfile --output type=local,dest=<folder> .
# writes what `pnpm --filter @worship-q/router build` puts in dist/ into <folder>.
FROM node:22-slim AS build
RUN corepack enable
WORKDIR /repo
# The same first steps as the server's image, so its cached download serves both.
COPY pnpm-lock.yaml pnpm-workspace.yaml package.json ./
RUN pnpm fetch
COPY . .
RUN pnpm install --offline --frozen-lockfile --filter @worship-q/router...
RUN pnpm --filter @worship-q/router build

FROM scratch
COPY --from=build /repo/apps/router/dist/ /
