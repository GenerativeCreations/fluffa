# Fluffa

Animal football in the browser. Pick a national squad of animals and play friends or the computer,
with 5, 7 or 11 a side. Play it at [fluffaworldcup.com](https://fluffaworldcup.com).

The match runs on the server, a Rust module for [SpacetimeDB](https://spacetimedb.com). The browser
draws it with Next.js and React Three Fiber. The animals, stadiums, crowd noise and music are made
in code.

## Run it

You need [Bun](https://bun.sh) 1.4, Node.js 22, Rust with the `wasm32-unknown-unknown` target, and
the [SpacetimeDB](https://spacetimedb.com/install) command line, version 2.6.

```bash
(cd client && bun install --frozen-lockfile)
bun run stdb:start      # the database, in its own terminal
bun run stdb:publish    # builds the match and puts it in the database
bun run dev             # the game, in its own terminal
```

Open **http://127.0.0.1:47038**. To look at the animals without a database, open `/art-lab`.

After changing `server/src`, run `bun run stdb:generate` so the browser side matches.

To put it online, set `NEXT_PUBLIC_SPACETIMEDB_URI` and `NEXT_PUBLIC_SPACETIMEDB_MODULE` when you
build. [client/README.md](client/README.md) explains both.

## Where things are

| Folder | What it holds |
|---|---|
| `client/` | The website and the game you see |
| `server/` | The match itself: movement, passing, shooting, goalkeepers, scores |
| `services/chat-ingestion/` | Lets a Twitch or YouTube chat vote during a match |
| `shared/`, `scripts/` | The pitch's measurements, and the tools that write generated files |
| `assets/` | The capybara's Blender source |
| `tests/`, `client/tests/` | The tests: `bun test` in this folder, and in `client/` |

## What it uses from others

The flags come from [flag-icons](https://github.com/lipis/flag-icons) (MIT) and the fonts are Geist
and Geist Mono (SIL Open Font License). Their licences sit beside them.

## Licence

[MIT](LICENSE) for the code and the original art. It doesn't cover the flags, the fonts, or SpacetimeDB and the
patch to it in `deploy/runtime`, which have their own licences beside them.
