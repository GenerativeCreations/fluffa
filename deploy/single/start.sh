#!/bin/sh
# Boot order matters: private database, then this release's module, then the
# public door. Nobody can connect while the module is being replaced.
set -eu
umask 077
fail() { printf 'Fluffa: %s\n' "$1" >&2; exit 1; }

volume=${RAILWAY_VOLUME_MOUNT_PATH:-${FLUFFA_VOLUME_MOUNT:-}}
[ -n "$volume" ] && [ -d "$volume" ] || fail 'attach a volume first; saved teams and signing keys live there.'
share=${FLUFFA_SHARE:-/usr/share/fluffa}
etc=${FLUFFA_ETC:-/etc/fluffa}
work=${FLUFFA_WORK:-/run/fluffa}
port=${PORT:-8080}
db_port=${FLUFFA_LISTEN_PORT:-3000}
public_host=$(cat "$share/public-host")
for number in "$port" "$db_port"; do
    case "$number" in ''|*[!0-9]*) fail 'ports must be numbers.' ;; esac
done
case "$public_host" in ''|*[!a-zA-Z0-9.:-]*) fail 'the public host is not a plain host name.' ;; esac

# The volume arrives owned by root. The database runs as its own user in one
# private folder and the publishing credential stays in another.
mkdir -p "$volume/runtime" "$volume/owner" "$work"
chown 10100:10100 "$volume/runtime" "$volume/owner"
chmod 700 "$volume/runtime" "$volume/owner"
chmod 755 "$volume" "$work"
as_fluffa() { setpriv --reuid=10100 --regid=10100 --clear-groups --no-new-privs "$@"; }

history() { as_fluffa python3 -I /usr/local/lib/fluffa/history.py "$1" "$volume/runtime/data"; }
history configure || fail 'could not prepare the database log settings.'

FLUFFA_VOLUME_ROOT="$volume/runtime" FLUFFA_LISTEN_HOST=127.0.0.1 FLUFFA_LISTEN_PORT="$db_port" \
FLUFFA_RUNTIME_BINARY="${FLUFFA_RUNTIME_BINARY:-/usr/local/bin/spacetimedb-standalone}" \
FLUFFA_RUNTIME_CONFIG="$etc/config.toml" \
    setpriv --reuid=10100 --regid=10100 --clear-groups --no-new-privs fluffa-runtime &
database=$!
web=
stop() {
    trap - TERM INT
    [ -z "$web" ] || kill -QUIT "$web" 2>/dev/null || true
    kill -TERM "$database" 2>/dev/null || true
    wait "$database" 2>/dev/null || true
}
trap 'stop; exit 0' TERM INT

server="http://127.0.0.1:$db_port"
tries=0
until curl -fsS -m 2 -o /dev/null "$server/v1/ping" 2>/dev/null; do
    kill -0 "$database" 2>/dev/null || fail 'the database stopped while starting.'
    tries=$((tries + 1)); [ "$tries" -lt 120 ] || { stop; fail 'the database did not answer.'; }
    sleep 0.5
done

# The first boot creates the database owner; later boots must reuse it, or the
# update is refused. Command output can hold credentials, so it is never printed.
owner="$volume/owner/cli.toml"
cli() { as_fluffa env -i PATH=/usr/local/bin:/usr/bin:/bin HOME="$volume/owner" NO_COLOR=1 \
    timeout 120 spacetimedb-cli --config-path="$owner" "$@" > "$volume/owner/last.log" 2>&1 < /dev/null; }
as_fluffa touch "$volume/owner/last.log"
chmod 666 "$volume/owner/last.log"
if [ ! -s "$owner" ]; then
    cli login --server-issued-login "$server" --no-browser || { stop; fail 'could not create the database owner.'; }
fi
cp "$share/fluffa.wasm" "$work/fluffa.wasm" && chmod 644 "$work/fluffa.wasm"
# Saved data is never deleted. Old pages cannot be connected at this point.
cli publish fluffa --server "$server" --bin-path "$work/fluffa.wasm" --delete-data=never \
    --yes=remote,skip-login,break-clients --no-config || { stop; fail 'the game module was refused; saved data was left alone.'; }

sed -e "s|@PORT@|$port|g" -e "s|@DB_PORT@|$db_port|g" -e "s|@HOST@|$public_host|g" \
    -e "s|@WEB@|$share/web|g" -e "s|@WORK@|$work|g" "$etc/nginx.conf.template" > "$work/nginx.conf"
nginx -t -q -c "$work/nginx.conf" || { stop; fail 'the web server settings are invalid.'; }
nginx -c "$work/nginx.conf" -g 'daemon off;' &
web=$!
printf 'Fluffa: open on port %s\n' "$port"

# If either half dies the service must restart as a whole. About every ten
# minutes, log that no restart could need any more is removed.
rounds=0
while kill -0 "$database" 2>/dev/null && kill -0 "$web" 2>/dev/null; do
    sleep 2 & wait $! || true
    rounds=$((rounds + 1))
    if [ "$rounds" -ge 300 ]; then
        rounds=0
        history prune || printf 'Fluffa: old database log was not removed.\n' >&2
    fi
done
stop
fail 'a part of the service stopped.'
