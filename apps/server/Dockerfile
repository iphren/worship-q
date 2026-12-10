# Build from the repository root:  docker build -f apps/server/Dockerfile -t worship-q-server .
FROM node:22-slim AS build
RUN corepack enable
WORKDIR /repo
# Packages are downloaded from the lockfile alone, so this layer stays cached until the
# dependencies change; the install below then links them without the network.
COPY pnpm-lock.yaml pnpm-workspace.yaml package.json ./
RUN pnpm fetch
COPY . .
RUN pnpm install --offline --frozen-lockfile --filter @worship-q/server... --filter @worship-q/remote-web... --filter @worship-q/output-web... --filter @worship-q/admin-web...
RUN pnpm --filter @worship-q/remote-web build && pnpm --filter @worship-q/output-web build && pnpm --filter @worship-q/admin-web build && pnpm --filter @worship-q/server build
# Only the server's runtime dependencies go into the image.
RUN pnpm --filter @worship-q/server deploy --prod /out

FROM node:22-slim
# Slide deck import: LibreOffice lays out the slides, Ghostscript draws them, and the fonts
# keep text where the author put it. Noto CJK covers Chinese, with AR PL UKai and UMing for
# decks set in 楷体 and 宋体; Carlito, Caladea and Liberation have the same widths as Calibri,
# Cambria, Arial and Times New Roman, and Liberation Sans Narrow (from fonts-liberation)
# stands in for condensed fonts. Noto CJK is marked to use lines of the usual height
# (see the script), in the layer that installs it so the image holds one copy.
COPY apps/server/prefer-typo-metrics.py /tmp/
RUN apt-get update \
 && apt-get install -y --no-install-recommends libreoffice-impress ghostscript \
      fonts-noto-cjk fonts-arphic-ukai fonts-arphic-uming fonts-liberation fonts-liberation2 fonts-dejavu-core fonts-crosextra-carlito fonts-crosextra-caladea \
      python3-fonttools \
 && python3 /tmp/prefer-typo-metrics.py \
 && apt-get purge -y --auto-remove python3-fonttools \
 && fc-cache -f \
 && rm -rf /var/lib/apt/lists/* /tmp/prefer-typo-metrics.py
# Microsoft's free core fonts (Arial, Trebuchet MS, Georgia, Verdana…) are fetched from their
# mirror while building. Without them the image still works; those fonts are substituted.
RUN sed -i 's/^Components: main$/Components: main contrib/' /etc/apt/sources.list.d/debian.sources \
 && echo 'ttf-mscorefonts-installer msttcorefonts/accepted-mscorefonts-eula select true' | debconf-set-selections \
 && apt-get update \
 && (apt-get install -y --no-install-recommends ttf-mscorefonts-installer \
     || echo 'Microsoft core fonts unavailable; continuing without them.') \
 && rm -rf /var/lib/apt/lists/*
ENV NODE_ENV=production WORSHIP_Q_DATA=/data PORT=8080
WORKDIR /app
COPY --from=build /out/node_modules ./node_modules
COPY --from=build /repo/apps/server/dist ./dist
COPY --from=build /repo/apps/remote/dist ./remote
COPY --from=build /repo/apps/output/dist ./output
COPY --from=build /repo/apps/admin/dist ./admin
# The server runs as `node`; a new volume takes this folder's owner.
RUN mkdir -p /data && chown node:node /data
VOLUME /data
# 8081 is the local API (service records R20): publish it on 127.0.0.1 only.
EXPOSE 8080 8081
USER node
CMD ["node", "--no-warnings", "dist/main.js"]
