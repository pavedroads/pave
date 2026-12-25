# One image, three programs: api, cells and releases. The only argument says which one starts, see main.ts.
FROM docker.io/library/node:26-slim@sha256:a74d637856659a6f5bb7e8e815a0c9c0be1901711ae0d0279c1e8a53e8d0c27e AS packages
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev --ignore-scripts --no-audit --no-fund

# GitHub's own command checks the signed proofs of an image, also without the internet (api/proofs.ts).
FROM docker.io/library/node:26-slim@sha256:a74d637856659a6f5bb7e8e815a0c9c0be1901711ae0d0279c1e8a53e8d0c27e AS gh
ADD --checksum=sha256:bb766f710eef8ede859c18578c72c327597cd4c8a85b06001b1f3843c6019386 https://github.com/cli/cli/releases/download/v2.102.0/gh_2.102.0_linux_amd64.tar.gz /gh.tar.gz
RUN tar -xzf /gh.tar.gz --strip-components=2 -C /usr/local/bin gh_2.102.0_linux_amd64/bin/gh

FROM gcr.io/distroless/nodejs26-debian13:nonroot@sha256:1999add58ac3e8267655ac284abb7a518edd4bc39c2d41fa77beb50844421661
WORKDIR /app
COPY --from=gh /usr/local/bin/gh /usr/bin/gh
COPY --from=packages /app/node_modules ./node_modules
COPY . .
ENTRYPOINT ["/nodejs/bin/node", "/app/main.ts"]
