# Fluffa client

Next.js, React Three Fiber and the SpacetimeDB SDK. `bun install --frozen-lockfile`, then `bun run dev`
serves it at `http://127.0.0.1:47038`.

It looks for the database at `ws://127.0.0.1:3000` and the module `fluffa`. To use others, copy
`../.env.example` to `.env.local` and change `NEXT_PUBLIC_SPACETIMEDB_URI` and
`NEXT_PUBLIC_SPACETIMEDB_MODULE`.

A production build needs both set, and the address must start with `https://` or `wss://`. To try a
production build on your own computer, set `NEXT_PUBLIC_FLUFFA_ALLOW_INSECURE_LOOPBACK_PRODUCTION_TEST=1`
with a `ws://127.0.0.1` address. These values end up in the page, so never put a secret in them.

`/` is the website and `/play` is the game. `/play?quick=1&nation=N` kicks off without the lobby.
`/art-lab` shows the animals and works in development only.

Checks: `bun x tsc --noEmit`, `bun run lint`, `bun run build --webpack`. The files in
`src/module_bindings` are generated from the Rust module, so don't edit them by hand.
