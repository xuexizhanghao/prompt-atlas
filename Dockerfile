# Override NODE_IMAGE / APT_MIRROR (see .env.example) when Docker Hub or deb.debian.org is unreachable.
ARG NODE_IMAGE=node:24-bookworm-slim
FROM ${NODE_IMAGE} AS base
ARG APT_MIRROR=
WORKDIR /app
# ZZAI public HTML parser uses Python standard library only.
RUN if [ -n "$APT_MIRROR" ]; then sed -i "s|deb.debian.org|$APT_MIRROR|g" /etc/apt/sources.list.d/debian.sources; fi \
 && apt-get update && apt-get install -y --no-install-recommends python3 && rm -rf /var/lib/apt/lists/*
COPY package.json package-lock.json ./
RUN npm ci --omit=dev
COPY server/ ./server/
COPY src/ ./src/
COPY scripts/ ./scripts/

FROM base AS test
COPY tests/ ./tests/
RUN npm test

FROM base AS runtime
ENV NODE_ENV=production HOST=0.0.0.0 PORT=8765 ATLAS_DB=/app/data/atlas.sqlite
RUN mkdir -p /app/data && chown node:node /app/data
USER node
EXPOSE 8765
CMD ["node", "server/index.mjs"]
