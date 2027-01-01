#!/bin/sh
# Lock the directory inode, then exec preparation with the lock FD inherited.
# Kernel ownership survives exec and is released even on SIGKILL/container loss.
exec python3 - "$0" "$@" <<'PY'
import fcntl
import os
import stat
import sys

def fail(message):
    print('Fluffa runtime startup: ' + message, file=sys.stderr)
    raise SystemExit(1)

if len(sys.argv) != 2:
    fail('arguments are not accepted; configure the documented FLUFFA_* variables (PG stays disabled).')
root = os.environ.get('FLUFFA_VOLUME_ROOT', '')
if not root.startswith('/') or root == '/' or os.path.realpath(root) != root or root.endswith('/'):
    fail('use a canonical absolute dedicated volume directory without symlinks, dot segments or trailing slash.')
try:
    info = os.lstat(root)
    if not stat.S_ISDIR(info.st_mode) or info.st_uid != os.getuid():
        fail('the dedicated volume directory must be a real directory owned by the runtime UID.')
    fd = os.open(root, os.O_RDONLY | os.O_DIRECTORY | os.O_NOFOLLOW)
    if (os.fstat(fd).st_dev, os.fstat(fd).st_ino) != (info.st_dev, info.st_ino):
        fail('the dedicated volume directory changed during lock acquisition.')
    try:
        fcntl.flock(fd, fcntl.LOCK_EX | fcntl.LOCK_NB)
    except BlockingIOError:
        fail('another initializer or runtime owns the volume lock.')
    os.set_inheritable(fd, True)
    source = open(sys.argv[1], 'rb').read()
    marker = b'\n# FLUFFA_BOOT_PREPARATION\n'
    if source.count(marker) != 1:
        fail('the packaged preparation source is invalid.')
    body = source.split(marker, 1)[1].decode()
    os.execv('/bin/sh', ['/bin/sh', '-c', body, sys.argv[1]])
except OSError:
    fail('cannot acquire the dedicated volume kernel lock.')
PY
# FLUFFA_BOOT_PREPARATION
# Prepare only the explicitly dedicated mounted directory, then replace PID 1.
set -eu
umask 077

fail() { printf 'Fluffa runtime startup: %s\n' "$1" >&2; exit 1; }
[ "$#" -eq 0 ] || fail 'arguments are not accepted; configure the documented FLUFFA_* variables (PG stays disabled).'
root=${FLUFFA_VOLUME_ROOT:?Set FLUFFA_VOLUME_ROOT to an existing dedicated volume subdirectory}
binary=${FLUFFA_RUNTIME_BINARY:?Set FLUFFA_RUNTIME_BINARY to the standalone executable}
host=${FLUFFA_LISTEN_HOST:?Set FLUFFA_LISTEN_HOST explicitly}
port=${FLUFFA_LISTEN_PORT:?Set FLUFFA_LISTEN_PORT explicitly}
case "$root" in /*) ;; *) fail 'FLUFFA_VOLUME_ROOT must be an absolute dedicated directory.' ;; esac
[ "$root" != / ] || fail 'the filesystem root is not a dedicated volume directory.'
[ -d "$root" ] && [ ! -L "$root" ] || fail 'the dedicated volume directory must already exist and must not be a symlink.'
[ "$(cd "$root" && pwd -P)" = "$root" ] || fail 'use the canonical volume directory path without symlinks, dot segments or trailing slash.'
case "$binary" in /*) ;; *) fail 'FLUFFA_RUNTIME_BINARY must be an absolute executable path.' ;; esac
[ -f "$binary" ] && [ -x "$binary" ] || fail 'the configured standalone binary is not executable.'
case "$host" in 0.0.0.0|127.0.0.1|'[::]'|'[::1]') ;; *) fail 'FLUFFA_LISTEN_HOST must be 0.0.0.0, 127.0.0.1, [::], or [::1].' ;; esac
case "$port" in ''|*[!0-9]*|0*) fail 'FLUFFA_LISTEN_PORT must be a decimal port from 1024 through 65535.' ;; esac
[ "${#port}" -le 5 ] && [ "$port" -ge 1024 ] && [ "$port" -le 65535 ] || fail 'FLUFFA_LISTEN_PORT must be from 1024 through 65535.'
command -v openssl >/dev/null 2>&1 || fail 'OpenSSL is required to validate or initialize signing keys.'
case "$(openssl version)" in 'OpenSSL 3.'*) ;; *) fail 'OpenSSL 3.x is required for signing-key validation; select the reviewed image toolchain on PATH.' ;; esac

uid=$(id -u)
owned_directory() {
    [ -d "$1" ] && [ ! -L "$1" ] || fail "$2 must be a real directory, not a symlink."
    violation=$(find "$1" -prune ! -user "$uid" -print) || fail "cannot inspect ownership of $2."
    [ -z "$violation" ] || fail "$2 must be owned by the runtime UID; provision volume ownership before startup."
}
regular_owned_file() {
    [ -f "$1" ] && [ ! -L "$1" ] || fail "$2 must be a regular file, not a symlink."
    violation=$(find "$1" -prune \( ! -user "$uid" -o -links +1 \) -print) || fail "cannot inspect ownership and links of $2."
    [ -z "$violation" ] || fail "$2 must be owned by the runtime UID and must not be hard-linked."
}
validate_config() {
    # Parse actual TOML (including quoted/dotted keys); never rewrite it.
    python3 - "$1" <<'PY' || fail 'configuration must be valid TOML without PG/PostgreSQL directives; PG ingress is forbidden.'
import sys
import tomllib

def check(value):
    if isinstance(value, dict):
        for key, child in value.items():
            name = key.lower().replace('_', '-')
            if any(part in ('pg', 'postgres', 'postgresql') for part in name.split('-')):
                raise ValueError('PG directive forbidden')
            check(child)
    elif isinstance(value, list):
        for child in value:
            check(child)
try:
    with open(sys.argv[1], 'rb') as stream:
        raw = stream.read(65537)
    if len(raw) > 65536:
        raise ValueError('configuration too large')
    check(tomllib.loads(raw.decode()))
except (OSError, ValueError, RecursionError):
    raise SystemExit(1)
PY
}
owned_directory "$root" 'The dedicated volume directory'
# Reject broad mount roots or leftovers before changing any of their modes.
for item in "$root"/* "$root"/.[!.]* "$root"/..?*; do
    [ -e "$item" ] || [ -L "$item" ] || continue
    case "$item" in "$root/data"|"$root/keys"|"$root/.boot-work") ;; *) fail 'the volume directory contains unrelated files or a legacy boot lock; use a dedicated subdirectory and inspect leftovers before retrying.' ;; esac
done
chmod 700 "$root" || fail 'cannot restrict the dedicated volume directory permissions.'
scratch="$root/.boot-work"
# This single reserved workspace is never live in another initializer while the
# inherited kernel lock is held. Recover only its exact owned, nonlinked layout.
if [ -e "$scratch" ] || [ -L "$scratch" ]; then
    owned_directory "$scratch" 'The reserved boot workspace'
    for item in "$scratch"/* "$scratch"/.[!.]* "$scratch"/..?*; do
        [ -e "$item" ] || [ -L "$item" ] || continue
        case "$item" in
            "$scratch/keys")
                owned_directory "$item" 'The staged signing-key directory'
                for key in "$item"/* "$item"/.[!.]* "$item"/..?*; do
                    [ -e "$key" ] || [ -L "$key" ] || continue
                    case "$key" in "$item/private.pem"|"$item/public.pem") regular_owned_file "$key" 'A staged signing key' ;; *) fail 'the staged signing-key directory contains unexpected files.' ;; esac
                done ;;
            "$scratch/config.toml")
                # Crash between atomic link installation and staging unlink:
                # permit only this exact two-link inode, never arbitrary links.
                if [ -f "$item" ] && [ ! -L "$item" ] && [ -n "$(find "$item" -prune -user "$uid" -links 2 -print)" ]; then
                    owned_directory "$root/data" 'The data directory'
                    [ -f "$root/data/config.toml" ] && [ ! -L "$root/data/config.toml" ] && [ "$item" -ef "$root/data/config.toml" ] || fail 'staged configuration has an unrelated hard link.'
                else
                    regular_owned_file "$item" 'The staged runtime configuration'
                fi ;;
            "$scratch/actual-curve.der"|"$scratch/expected-curve.der"|"$scratch/derived-public.der"|"$scratch/stored-public.der")
                regular_owned_file "$item" 'A boot validation artifact' ;;
            *) fail 'the reserved boot workspace contains unexpected files.' ;;
        esac
    done
    rm -rf "$scratch" || fail 'cannot recover the validated boot workspace.'
fi
mkdir "$scratch" || fail 'cannot create private initialization workspace.'
cleanup() {
    rm -rf "$scratch"
}
trap cleanup 0
trap 'exit 129' HUP
trap 'exit 130' INT
trap 'exit 143' TERM
data="$root/data"
keys="$root/keys"
if [ -e "$data" ] || [ -L "$data" ]; then owned_directory "$data" 'The data directory'; fi
if [ -e "$keys" ] || [ -L "$keys" ]; then
    owned_directory "$keys" 'The signing-key directory'
    regular_owned_file "$keys/private.pem" 'The private signing key'
    regular_owned_file "$keys/public.pem" 'The public signing key'
    for item in "$keys"/* "$keys"/.[!.]* "$keys"/..?*; do
        [ -e "$item" ] || [ -L "$item" ] || continue
        case "$item" in "$keys/private.pem"|"$keys/public.pem") ;; *) fail 'the signing-key directory contains unexpected files.' ;; esac
    done
else
    if [ -d "$data" ]; then
        entries=$(find "$data" -mindepth 1 -maxdepth 1 -print -quit) || fail 'cannot inspect existing data; refusing to generate signing keys.'
        [ -z "$entries" ] || fail 'existing data has no signing keys; restore its original complete keypair, never generate replacement identities.'
    fi
    mkdir "$scratch/keys"
    openssl genpkey -algorithm EC -pkeyopt ec_paramgen_curve:prime256v1 -out "$scratch/keys/private.pem" >/dev/null 2>&1 || fail 'cannot generate the first P-256 signing key.'
    openssl pkey -in "$scratch/keys/private.pem" -passin pass: -pubout -out "$scratch/keys/public.pem" >/dev/null 2>&1 || fail 'cannot derive the first public signing key.'
    # Atomic directory installation under the initialization lock; never replace keys.
    mv "$scratch/keys" "$keys" || fail 'cannot install the first complete signing-key directory.'
fi
chmod 700 "$keys"
chmod 600 "$keys/private.pem" "$keys/public.pem"
openssl ec -in "$keys/private.pem" -passin pass: -check -noout >/dev/null 2>&1 || fail 'private signing key is corrupt, encrypted, or not an EC key; restore the original keypair.'
openssl ec -in "$keys/private.pem" -passin pass: -param_out -outform DER >"$scratch/actual-curve.der" 2>/dev/null || fail 'cannot inspect the signing-key curve.'
openssl ecparam -name prime256v1 -outform DER >"$scratch/expected-curve.der" 2>/dev/null || fail 'OpenSSL cannot validate P-256 parameters.'
cmp -s "$scratch/actual-curve.der" "$scratch/expected-curve.der" || fail 'the signing key must use P-256 (prime256v1).'
openssl pkey -in "$keys/private.pem" -passin pass: -pubout -outform DER >"$scratch/derived-public.der" 2>/dev/null || fail 'cannot derive the stored private key public component.'
openssl pkey -pubin -in "$keys/public.pem" -pubout -outform DER >"$scratch/stored-public.der" 2>/dev/null || fail 'public signing key is corrupt; restore the original keypair.'
cmp -s "$scratch/derived-public.der" "$scratch/stored-public.der" || fail 'signing keys do not match; restore the original complete keypair.'

if [ ! -d "$data" ]; then mkdir "$data"; fi
chmod 700 "$data"
config="$data/config.toml"
if [ -e "$config" ] || [ -L "$config" ]; then
    regular_owned_file "$config" 'The persisted runtime configuration'
else
    entries=$(find "$data" -mindepth 1 -maxdepth 1 -print -quit) || fail 'cannot inspect the existing data directory.'
    [ -z "$entries" ] || fail 'existing data has no config.toml; restore its reviewed configuration before startup.'
    template=${FLUFFA_RUNTIME_CONFIG:?Set FLUFFA_RUNTIME_CONFIG to a reviewed nonsecret configuration template for first boot}
    case "$template" in /*) ;; *) fail 'FLUFFA_RUNTIME_CONFIG must be an absolute template path.' ;; esac
    [ -f "$template" ] && [ ! -L "$template" ] && [ -r "$template" ] || fail 'the first-boot configuration template must be a readable regular file, not a symlink.'
    cp "$template" "$scratch/config.toml" || fail 'cannot read the first-boot configuration template.'
    chmod 600 "$scratch/config.toml"
    validate_config "$scratch/config.toml"
    ln "$scratch/config.toml" "$config" || fail 'cannot install configuration without replacing an existing file.'
    rm "$scratch/config.toml"
fi
chmod 600 "$config"
# The pinned runtime has no PG configuration field: refuse PG-named directives
# so a future parser/config change cannot silently weaken this boot contract.
validate_config "$config"
cleanup
trap - 0 HUP INT TERM
printf 'Fluffa runtime startup: validated persistent state; starting HTTP/WebSocket listener with PG disabled.\n' >&2
# No passthrough arguments: data, keys, listener and PG policy cannot be overridden.
exec "$binary" start --listen-addr "$host:$port" --data-dir "$data" \
    --jwt-pub-key-path "$keys/public.pem" --jwt-priv-key-path "$keys/private.pem" \
    --non-interactive
