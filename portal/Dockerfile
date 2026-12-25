FROM ghcr.io/pavedroads/images/node-26:2026.12.25@sha256:1999add58ac3e8267655ac284abb7a518edd4bc39c2d41fa77beb50844421661
COPY build/node_modules /app/node_modules
COPY build/packages /app/packages
COPY build/templates /app/templates
COPY build/catalog-entities /app/catalog-entities
COPY build/package.json /app/
COPY build/backstage.json /app/
COPY build/app-config.yaml /app/
COPY build/start.mjs /app/
ENTRYPOINT ["/nodejs/bin/node", "/app/start.mjs"]
