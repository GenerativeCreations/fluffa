# Build from repository root with Docker BuildKit; AMD64 is the proposed target.
# Exact per-platform manifests, not moving tags or workstation caches.
FROM --platform=linux/amd64 rust:1.99.1-bookworm@sha256:8bf7188ae46ad73b801c8d405eedc13ce63a7852b562885743a56890723549a8 AS build
COPY deploy/runtime/snapshot.sources /etc/apt/sources.list.d/fluffa.sources
RUN rm -f /etc/apt/sources.list /etc/apt/sources.list.d/debian.sources \
    && apt-get update \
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
RUN git init \
    && git remote add origin https://github.com/clockworklabs/SpacetimeDB.git \
    && git fetch --depth=1 origin 31fd1c8c3346dfec38dfcc2e89c2ecf457cf26ff \
    && git checkout --detach FETCH_HEAD \
    && python3 /package/verify-inputs.py --source /source --apply
# Bypass rust-toolchain's unnecessary WASM target download for the host build.
# The official image supplies this exact compiler; verify it rather than update.
ENV RUSTUP_TOOLCHAIN=1.99.1 CARGO_INCREMENTAL=0
ENV OPENSSL_NO_VENDOR=1 OPENSSL_DIR=/openssl/install OPENSSL_STATIC=1 \
    OPENSSL_LIB_DIR=/openssl/install/lib OPENSSL_INCLUDE_DIR=/openssl/install/include
RUN mkdir /inputs \
    && rustc -vV > /inputs/rustc.txt \
    && cargo -Vv > /inputs/cargo.txt \
    && grep -Fxq 'release: 1.99.1' /inputs/rustc.txt \
    && grep -Fxq 'commit-hash: 58cf8f9c35b355199727627d07ae34a4e2846d67' /inputs/rustc.txt \
    && grep -Fxq 'host: x86_64-unknown-linux-gnu' /inputs/rustc.txt \
    && grep -Eq '^commit-hash: 5f94df478[0-9a-f]*$' /inputs/cargo.txt \
    && python3 /package/openssl-input.py check-cargo-env --prefix /openssl/install \
    && cargo tree --locked --target x86_64-unknown-linux-gnu --package spacetimedb-standalone --no-default-features --features fluffa-wasm-only --edges normal,build --prefix none --format '{p}' > /inputs/cargo-tree.txt \
    && python3 /package/verify-inputs.py --source /source --cargo-tree /inputs/cargo-tree.txt \
    && cargo test --locked --jobs 2 --target x86_64-unknown-linux-gnu --package spacetimedb-core --no-default-features --features fluffa-wasm-only host::wasmtime::wasmtime_module::tests \
    && cargo test --locked --jobs 2 --target x86_64-unknown-linux-gnu --package spacetimedb-core --no-default-features --features fluffa-wasm-only host::wasm_only_tests > /inputs/wasm-only-profile-tests.txt \
    && grep -F -q 'test host::wasm_only_tests::wasm_only_rejects_javascript_schema_extraction ... ok' /inputs/wasm-only-profile-tests.txt \
    && cargo test --locked --jobs 2 --target x86_64-unknown-linux-gnu --package spacetimedb-standalone --no-default-features --features fluffa-wasm-only wasm_only_reset_rejects_stored_javascript_before_mutation > /inputs/wasm-only-stored-js-reset-test.txt \
    && grep -F -q 'test tests::wasm_only_reset_rejects_stored_javascript_before_mutation ... ok' /inputs/wasm-only-stored-js-reset-test.txt \
    && cargo test --locked --jobs 2 --target x86_64-unknown-linux-gnu --package spacetimedb-standalone --no-default-features --features fluffa-wasm-only subcommands::start::tests::shutdown \
    && cargo test --locked --jobs 2 --target x86_64-unknown-linux-gnu --package spacetimedb-standalone --no-default-features --features fluffa-wasm-only release_native_input_versions -- --nocapture > /inputs/native-input-version-test.txt \
    && grep -F -q 'FLUFFA_RELEASE_OPENSSL_VERSION=3.5.10' /inputs/native-input-version-test.txt \
    && cargo test --locked --jobs 2 --target x86_64-unknown-linux-gnu --package spacetimedb-client-api --no-default-features --features spacetimedb-core/fluffa-wasm-only --lib shutdown_transport_deadline -- --test-threads=1 > /inputs/transport-tests.txt \
    && grep -Fq 'test result: ok. 4 passed; 0 failed; 0 ignored; 0 measured;' /inputs/transport-tests.txt \
    && cargo test --locked --jobs 2 --target x86_64-unknown-linux-gnu --package spacetimedb-core --no-default-features --features fluffa-wasm-only --lib db::relational_db::tests::view_cleanup_shutdown_joins_inflight_writer_before_returning -- --test-threads=1 > /inputs/held-writer-test.txt \
    && grep -Fq 'test result: ok. 1 passed; 0 failed; 0 ignored; 0 measured;' /inputs/held-writer-test.txt \
    && cargo test --locked --jobs 2 --target x86_64-unknown-linux-gnu --package spacetimedb-core --no-default-features --features fluffa-wasm-only --lib auth::token_validation::tests::fluffa_local_jwt_only -- --test-threads=1 > /inputs/local-auth-tests.txt \
    && grep -Fq 'test result: ok. 6 passed; 0 failed; 0 ignored; 0 measured;' /inputs/local-auth-tests.txt \
    && cargo build --release --locked --jobs 2 --target x86_64-unknown-linux-gnu --package spacetimedb-standalone --no-default-features --features fluffa-wasm-only \
    && python3 /package/verify-inputs.py --source /source --cargo-tree /inputs/cargo-tree.txt \
    && readelf -h target/x86_64-unknown-linux-gnu/release/spacetimedb-standalone > /inputs/elf-header.txt \
    && grep -q 'Advanced Micro Devices X86-64' /inputs/elf-header.txt \
    && sha256sum target/x86_64-unknown-linux-gnu/release/spacetimedb-standalone > /inputs/binary.sha256 \
    && dpkg-query -W > /inputs/build-packages.txt \
    && cc --version > /inputs/cc.txt \
    && ld --version > /inputs/ld.txt
RUN mkdir /inputs/openssl \
    && cp /openssl/provenance.json /openssl/build.log /openssl-inputs/source.tar.gz.asc /openssl-inputs/pubkeys.asc /inputs/openssl/ \
    && python3 /package/openssl-input.py verify-cargo-link --prefix /openssl/install \
       --provenance /openssl/provenance.json --cargo-target /source/target/x86_64-unknown-linux-gnu \
       --output /inputs/openssl/cargo-selection.json

FROM --platform=linux/amd64 debian:bookworm-slim@sha256:f3034a6ec3c1205360777c4aae76234998866ad18806ae62b63a3f84ccad782b
COPY deploy/runtime/snapshot.sources /etc/apt/sources.list.d/fluffa.sources
RUN rm -f /etc/apt/sources.list /etc/apt/sources.list.d/debian.sources \
    && apt-get update \
    && apt-get install -y --no-install-recommends python3 ca-certificates libstdc++6 libgcc-s1 \
    && rm -rf /var/lib/apt/lists/* \
    && groupadd --gid 10100 fluffa \
    && useradd --uid 10100 --gid 10100 --no-create-home --home-dir /nonexistent --shell /usr/sbin/nologin fluffa
COPY --from=build /source/target/x86_64-unknown-linux-gnu/release/spacetimedb-standalone /usr/local/bin/spacetimedb-standalone
COPY --from=build /openssl/install/bin/openssl /usr/local/bin/openssl
COPY --from=build /openssl/openssl-3.5.10/LICENSE.txt /usr/share/fluffa/LICENSE.openssl.txt
COPY --from=build /inputs /usr/share/fluffa/build-inputs
RUN ldd /usr/local/bin/spacetimedb-standalone > /usr/share/fluffa/build-inputs/runtime-ldd.txt \
    && ! grep -q 'not found' /usr/share/fluffa/build-inputs/runtime-ldd.txt \
    && ! grep -E -q 'lib(ssl|crypto)\.so' /usr/share/fluffa/build-inputs/runtime-ldd.txt \
    && openssl version -a > /usr/share/fluffa/build-inputs/openssl/runtime-cli.txt \
    && dpkg-query -W > /usr/share/fluffa/build-inputs/runtime-packages.txt
COPY --chmod=755 deploy/runtime/entrypoint.sh /usr/local/bin/fluffa-runtime
COPY deploy/runtime/runtime-template.toml /etc/fluffa/config.toml
COPY deploy/runtime/manifest.json deploy/runtime/linux-inputs.json deploy/runtime/LICENSE.spacetimedb.txt /usr/share/fluffa/
ENV FLUFFA_RUNTIME_BINARY=/usr/local/bin/spacetimedb-standalone FLUFFA_RUNTIME_CONFIG=/etc/fluffa/config.toml
USER 10100:10100
STOPSIGNAL SIGTERM
# No listener or mount defaults: explicit service configuration remains required.
ENTRYPOINT ["/usr/local/bin/fluffa-runtime"]
