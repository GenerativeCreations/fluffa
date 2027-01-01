# Bundled Geist fonts

Unmodified Geist Sans and Geist Mono variable WOFF2 files from the official
[Vercel Geist v1.7.2 release](https://github.com/vercel/geist-font/releases/tag/v1.7.2),
commit `a73329da8fc62afc917f796555202e4997f79b7c`. Both are licensed under OFL-1.1;
the upstream `OFL.txt` and `LICENSE.txt` are included unchanged.

`provenance.json` records the immutable source URLs, Git blob IDs, SHA-256 hashes
and byte lengths. Downloaded bytes were checked against the release tree's blob
IDs. This establishes reproducible source/bytes, not a claim that a font parser
can never have vulnerabilities.

The root layout uses `next/font/local`; application builds and visiting browsers
need no font request to Google or another font host. These files are web assets,
not system-wide font installations. Updates should deliberately replace these
files and provenance together and verify build/browser rendering.
