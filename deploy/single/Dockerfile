# One small service: website, public gateway and private database in one container.
# Build from the repository root. The database listens on loopback only.
FROM --platform=linux/amd64 rust:1.99.1-bookworm@sha256:8bf7188ae46ad73b801c8d405eedc13ce63a7852b562885743a56890723549a8 AS runtime
RUN apt-get update \
    && apt-get install -y --no-install-recommends python3 pkg-config clang cmake gpg gpgv \
    && rm -rf /var/lib/apt/lists/*
COPY deploy/runtime /package
ADD --checksum=sha256:809c73022dfbda5dc7c6c6908cb838d59cbbace61c02f4e6b5cbf0b3c456ca03 https://github.com/openssl/openssl/releases/download/openssl-3.5.10/openssl-3.5.10.tar.gz /openssl-inputs/source.tar.gz
ADD --checksum=sha256:4e5d2a47208b18db1859b1c612bdb09b57a53c2941b643ace215081a0582798d https://github.com/openssl/openssl/releases/download/openssl-3.5.10/openssl-3.5.10.tar.gz.asc /openssl-inputs/source.tar.gz.asc
ADD --checksum=sha256:56e106cd1c44bdb117aec24795f6dfbecaa9bfa0a2901b85331f0059aad16d53 https://openssl-library.org/source/pubkeys.asc /openssl-inputs/pubkeys.asc
RUN python3 /package/openssl-input.py build --archive /openssl-inputs/source.tar.gz \
    --signature /openssl-inputs/source.tar.gz.asc --key /openssl-inputs/pubkeys.asc \
    --work /openssl --gpg /usr/bin/gpg --jobs 2
WORKDIR /source
RUN git init -q \
    && git remote add origin https://github.com/clockworklabs/SpacetimeDB.git \
    && git fetch -q --depth=1 origin 31fd1c8c3346dfec38dfcc2e89c2ecf457cf26ff \
    && git checkout -q --detach FETCH_HEAD \
    && python3 /package/verify-inputs.py --source /source --apply
ENV RUSTUP_TOOLCHAIN=1.99.1 CARGO_INCREMENTAL=0
ENV OPENSSL_NO_VENDOR=1 OPENSSL_DIR=/openssl/install OPENSSL_STATIC=1 \
    OPENSSL_LIB_DIR=/openssl/install/lib OPENSSL_INCLUDE_DIR=/openssl/install/include
# The runtime's own tests run in deploy/runtime/Dockerfile and the Linux
# verification workflow; this recipe builds the same source and feature set.
RUN python3 /package/openssl-input.py check-cargo-env --prefix /openssl/install \
    && cargo build --release --locked --target x86_64-unknown-linux-gnu \
       --package spacetimedb-standalone --no-default-features --features fluffa-wasm-only \
    && cp target/x86_64-unknown-linux-gnu/release/spacetimedb-standalone /spacetimedb-standalone

FROM --platform=linux/amd64 rust:1.99.1-bookworm@sha256:8bf7188ae46ad73b801c8d405eedc13ce63a7852b562885743a56890723549a8 AS module
RUN apt-get update && apt-get install -y --no-install-recommends python3 && rm -rf /var/lib/apt/lists/*
ADD --checksum=sha256:24f5c011a1c5b14e9458f230f67f4700f2c89ce1d26bfee35c1f4d3570dc1ac8 https://github.com/clockworklabs/SpacetimeDB/releases/download/v2.6.0/spacetime-x86_64-unknown-linux-gnu.tar.gz /archive.tar.gz
COPY deploy/rehearsal/extract-cli.py /extract-cli.py
RUN python3 /extract-cli.py /archive.tar.gz /usr/local/bin/spacetimedb-cli
ENV RUSTUP_TOOLCHAIN=1.99.1
RUN rustup target add wasm32-unknown-unknown
COPY server /server
# The rollout manifest builds the same source with "Create match" switched on.
RUN spacetimedb-cli build --module-path /server/rollout-enabled --lint-dir ../src \
    && cp /server/rollout-enabled/target/wasm32-unknown-unknown/release/fluffa_rollout.wasm /fluffa.wasm

FROM --platform=linux/amd64 oven/bun:1.4.2-debian@sha256:53710ce0f14eef8312521c586a7ae1d9aeab4011840f09f1966073b68fc2e2ab AS bun
FROM --platform=linux/amd64 node:22.23.3-bookworm-slim@sha256:25330af3531fb5e23318554a0aa911125b6e91b1b777edf7655501d207c067a2 AS web
COPY --from=bun /usr/local/bin/bun /usr/local/bin/bun
WORKDIR /app
COPY client/package.json client/bun.lock ./
RUN bun install --frozen-lockfile --ignore-scripts
COPY client ./
# The address the page is served from, known once the service has its domain.
ARG RAILWAY_PUBLIC_DOMAIN
ARG FLUFFA_PUBLIC_HOST=$RAILWAY_PUBLIC_DOMAIN
RUN test -n "$FLUFFA_PUBLIC_HOST" \
    && NEXT_PUBLIC_SPACETIMEDB_URI="wss://$FLUFFA_PUBLIC_HOST" NEXT_PUBLIC_SPACETIMEDB_MODULE=fluffa \
       NEXT_TELEMETRY_DISABLED=1 NODE_ENV=production FLUFFA_WEB_STATIC=1 bun run build --webpack \
    && printf '%s' "$FLUFFA_PUBLIC_HOST" > /public-host

FROM --platform=linux/amd64 debian:bookworm-slim@sha256:f3034a6ec3c1205360777c4aae76234998866ad18806ae62b63a3f84ccad782b
RUN apt-get update \
    && apt-get install -y --no-install-recommends python3 ca-certificates curl nginx-light libssl3 libstdc++6 libgcc-s1 \
    && rm -rf /var/lib/apt/lists/* \
    && groupadd --gid 10100 fluffa \
    && useradd --uid 10100 --gid 10100 --no-create-home --home-dir /nonexistent --shell /usr/sbin/nologin fluffa
COPY --from=runtime /spacetimedb-standalone /usr/local/bin/spacetimedb-standalone
COPY --from=runtime /openssl/install/bin/openssl /usr/local/bin/openssl
COPY --from=runtime /openssl/openssl-3.5.10/LICENSE.txt /usr/share/fluffa/LICENSE.openssl.txt
COPY --from=module /usr/local/bin/spacetimedb-cli /usr/local/bin/spacetimedb-cli
COPY --from=module /fluffa.wasm /usr/share/fluffa/fluffa.wasm
COPY --from=web /app/out /usr/share/fluffa/web
COPY --from=web /public-host /usr/share/fluffa/public-host
COPY --chmod=755 deploy/runtime/entrypoint.sh /usr/local/bin/fluffa-runtime
COPY deploy/runtime/runtime-template.toml /etc/fluffa/config.toml
COPY deploy/runtime/LICENSE.spacetimedb.txt /usr/share/fluffa/
COPY deploy/single/nginx.conf.template /etc/fluffa/nginx.conf.template
COPY deploy/single/history.py /usr/local/lib/fluffa/history.py
COPY --chmod=755 deploy/single/start.sh /usr/local/bin/fluffa-single
STOPSIGNAL SIGTERM
ENTRYPOINT ["/usr/local/bin/fluffa-single"]
