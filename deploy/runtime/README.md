# The database Fluffa runs on

Fluffa's live server uses SpacetimeDB 2.6.0 with a patch: newer versions of its dependencies, a clean
shutdown, and only the parts the game needs. `../single/Dockerfile` fetches SpacetimeDB's source,
checks it, applies `spacetimedb-2.6.0-fluffa.patch` and builds it. For local play you don't need any
of this; the normal SpacetimeDB download works.

SpacetimeDB is made by Clockwork Laboratories and isn't covered by Fluffa's licence. It comes under
the Business Source License in [LICENSE.spacetimedb.txt](LICENSE.spacetimedb.txt), which allows one
instance in production.
