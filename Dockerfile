FROM ghcr.io/pavedroads/images/node-26:2026.12.25@sha256:1999add58ac3e8267655ac284abb7a518edd4bc39c2d41fa77beb50844421661
COPY build/gh /app/gh
COPY build/node_modules /app/node_modules
COPY build/package.json /app/
COPY build/api /app/api
COPY build/cells /app/cells
COPY build/releases /app/releases
COPY build/tables /app/tables
COPY build/main.ts /app/
ENTRYPOINT ["/nodejs/bin/node", "/app/main.ts"]
