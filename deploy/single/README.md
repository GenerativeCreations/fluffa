# Single-service release

One container holds the website, the public gateway and the private database, so
Fluffa runs as one small Railway service on one address. It is the setup
the public game uses.

What it keeps from the reviewed design:

- The database listens on loopback only. Nginx exposes the site, the game socket
  and the reconnect token exchange. SQL, publishing and identity routes answer 404.
- The database is the patched runtime in [../runtime](../runtime/README.md), run by
  its own unprivileged user through the same entrypoint checks.
- Signing keys, saved teams and the publishing credential live on the volume.
- A release never deletes data, and nobody can connect while the module changes.

## Settings

| Setting | Value |
| --- | --- |
| Dockerfile path | `deploy/single/Dockerfile` |
| Volume | one, mounted at `/data` |
| Public domain | generate it before the first build; the page is built for it |
| `FLUFFA_PUBLIC_HOST` | the domain players use, such as `fluffaworldcup.com`; without it the page is built for the host's own address |
| Healthcheck | `/livez`, which answers only once the game is ready |
| Replicas | exactly one |
| `PORT` | `8080` |

Changing the domain needs a new build. Point the domain at the service and wait
for its certificate first, then set `FLUFFA_PUBLIC_HOST` and release. The host's
own address and `www` then forward to it, so old invitations keep working. A
browser keeps a player's identity per address, so returning players start fresh
on a new one. A release restarts the service, so running
matches end; saved teams and results stay.

## Match results

Each finished friendly or World Cup match is saved by `server/src/history.rs`: when
it ended, its length, format, difficulty, teams and score, and for each person the
anonymous player identity, the name they used, their side, goals, time played,
result and whether they left early. Practice and Scrimmage are not saved. The tables are
private, so only the database owner can read them, and nothing expires yet. No
address, email or device detail is stored.

## Disk use

The database logs every transaction, about 5 MB for each minute a match is in play,
and never deletes any by itself. `history.py` closes the log every 32 MB, which also
makes the database snapshot and compress it, and about every ten minutes removes log
from before the second newest snapshot that is certain to be on disk. Saved teams and results are in the snapshots.
What is lost is the ability to replay the distant past, which nothing here uses.

An older volume needs free space of half its log for the first compression. Without
it the log is left as it is and the service says so; enlarge the volume and restart.

## What strangers can and cannot do

- One visitor may hold 16 of the 64 game connections and start 2 new ones a
  second after a burst of 16, so one person cannot lock everyone out. Visitors are
  told apart by `X-Real-IP`, which Railway's edge sets; an IPv6 home counts once.
  People on one shared network share the 16. Several networks together can still
  fill all 64.
- Every page tells the browser to refuse being framed, to load scripts only from
  this address and to connect only to this address. `'unsafe-eval'` has to stay:
  the SpacetimeDB client builds its decoders as code and the game will not connect
  without it. Add a header at the server level of the nginx template, never in a
  location, because a location with its own drops all the others.
- Abusive player and team names become "Player" and "Custom XI"; see
  `server/src/names.rs`. It is a short word list, not moderation. Names saved
  before it stay until that person plays again.

## Many matches at once

This release builds `server/rollout-enabled`, which turns on "Create match". The
server allows 32 matches in total and one per player. A player's own lobby closes
after 30 minutes without activity, so a link they sent keeps working; when every
room is taken, one that has been empty for ten minutes makes way. On December 24, 2026 a local run of 31 simultaneous matches,
each with a separate player, used about 0.6 of one core and 126 MB and delivered
a median of 24 updates a second. That run used short sessions from one machine;
it does not measure hostile traffic. Someone can still fill the free rooms with
throwaway identities until those rooms expire.
