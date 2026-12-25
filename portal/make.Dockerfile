# Makes the files of the portal from nothing: OpenRiti's portal at one commit, our patch of a few lines, and our pages.
# `node portal/build.ts` runs it and leaves them in portal/build/. The image itself is made from Dockerfile, which only copies:
# the shared build signs no other shape (github.com/pavedroads/platform-workflows/blob/main/docs/lock.md).
# The order of the steps follows OpenRiti's own Dockerfile for a portal (Apache-2.0).
# Every version is fixed: the tools by digest, the source by commit, each package by its checksum in yarn.lock.

FROM docker.io/library/node:26-trixie@sha256:92161bd46fb90ae229ff170d73c37f231bb152f52d2264b72b8ac5d00c760f21 AS tools
# Programs in C are compiled here, against the headers of this Node. Nothing ready-made is fetched for them.
ENV npm_config_build_from_source=true npm_config_nodedir=/usr/local JOBS=max YARN_ENABLE_TELEMETRY=0
USER node
WORKDIR /app

# With OpenRiti's own list of packages. `./try list` makes ours out of it.
FROM tools AS template
# v1.4.0-m.4 of https://github.com/openriti-platform/portal-template
ADD --chown=node:node https://github.com/openriti-platform/portal-template.git#28d17dc45c561d11096edf721ca7d1480ef80ecf ./
COPY --chown=node:node portal.patch /tmp/
RUN git apply /tmp/portal.patch
COPY --chown=node:node plugin/package.json plugins/pave/

FROM template AS source
COPY --chown=node:node yarn.lock ./

FROM source AS build
# Nothing in C is needed to make the pages, so nothing is compiled for them.
RUN --mount=type=cache,id=portal-packages,target=/home/node/.yarn/berry,uid=1000,gid=1000 \
    .yarn/releases/yarn-4.18.0.cjs install --immutable --mode=skip-build
COPY --chown=node:node openriti-words.mjs /tmp/
RUN node /tmp/openriti-words.mjs
COPY --chown=node:node plugin plugins/pave
RUN .yarn/releases/yarn-4.18.0.cjs tsc \
 && .yarn/releases/yarn-4.18.0.cjs workspace backend build \
 && mkdir /tmp/start \
 && tar -xzf packages/backend/dist/skeleton.tar.gz -C /tmp/start \
 && tar -xzf packages/backend/dist/bundle.tar.gz -C /tmp/start \
 && find /tmp/start -name '*.map' -delete

# Only the packages that the server needs while it runs. Those of the pages are inside the pages.
# OpenRiti's server names its drawing library too, but takes only types from it: 190 MB, mostly icons.
FROM source AS packages
RUN --mount=type=cache,id=portal-packages,target=/home/node/.yarn/berry,uid=1000,gid=1000 \
    .yarn/releases/yarn-4.18.0.cjs workspaces focus backend --production \
 && rm -r node_modules/@openriti/cell-diagram node_modules/@mui node_modules/@material-ui node_modules/@projectstorm \
 && find node_modules -type f \( -name '*.map' -o -name '*.c' -o -name '*.cc' -o -name '*.cpp' -o -name '*.h' -o -name '*.o' -o -name '*.a' \) -delete \
 && find node_modules -type f -name '*.md' -not -iname 'licen*' -not -iname 'notice*' -not -iname 'copying*' -delete

FROM scratch AS files
COPY --from=packages /app/node_modules /node_modules
COPY --from=build /app/backstage.json /tmp/start /
COPY --from=source /app/app-config.production.yaml /app-config.yaml
COPY --from=source /app/templates /templates
COPY --from=source /app/catalog-entities /catalog-entities
COPY start.mjs /
