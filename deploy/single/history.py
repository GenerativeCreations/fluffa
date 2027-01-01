#!/usr/bin/env python3
"""Keep the database's record of past transactions from filling the volume.

SpacetimeDB appends every transaction to a log and never deletes it. A match in
play writes about 5 MB a minute. Old log is only read on restart, to replay what
came after the latest snapshot, so log from before an older snapshot is dead weight.

  history.py configure DATA   once, before the database starts
  history.py prune DATA       now and then, while it runs
"""
import re
import shutil
import sys
import tomllib
from pathlib import Path

# A full segment is closed, and closing one makes the database take a snapshot and
# compress the log before it. The built-in size is 1 GB, which our volume never reached.
SEGMENT_BYTES = 32 * 1024 * 1024
LOG = ".stdb.log"
INDEX = ".stdb.ofs"
SNAPSHOT = ".snapshot_dir"
# Restart uses the newest good snapshot. The one before it is the fallback, and one more
# is left alone because the database may still be compressing it.
FALLBACK = 2
KEPT = 3


def replicas(data):
    return [path for path in sorted((data / "replicas").glob("*")) if path.name.isdigit() and path.is_dir()]


def numbered(folder, suffix):
    """Offsets in a folder, oldest first; anything not named exactly as expected is left out."""
    found = [re.fullmatch(r"(\d{20})" + re.escape(suffix), path.name) for path in folder.glob("*" + suffix)]
    return sorted(int(match[1]) for match in found if match)


def complete_snapshots(folder):
    """A snapshot being written has a lock beside it, and its summary file comes last."""
    return [offset for offset in numbered(folder, SNAPSHOT)
            if not list(folder.glob(f"{offset:020}*.lock"))
            and (folder / f"{offset:020}{SNAPSHOT}" / f"{offset:020}.snapshot_bsatn").is_file()]


def configure(data):
    # Left by a stop in the middle of a compression; nothing is running yet to own them.
    for replica in replicas(data):
        for leftover in (replica / "clog").glob(".tmp*"):
            leftover.unlink()
    config = data / "config.toml"
    if not config.is_file():
        return  # First start: the template it is copied from already has the setting.
    if "commitlog" in tomllib.loads(config.read_text()):
        return
    # The first close compresses the whole old log into a new file before removing it.
    largest = max((path.stat().st_size for replica in replicas(data)
                   for path in (replica / "clog").glob("*" + LOG)), default=0)
    if shutil.disk_usage(data).free < largest // 2:
        print("Fluffa: not enough free space to shrink the old log; enlarge the volume and restart.", file=sys.stderr)
        return
    with config.open("a") as file:
        file.write(f"\n[commitlog]\nmax-segment-size = {SEGMENT_BYTES}\n")


def prune(data):
    for replica in replicas(data):
        snapshots = complete_snapshots(replica / "snapshots")
        segments = numbered(replica / "clog", LOG)
        # A snapshot can be taken moments before its transactions reach the disk, and after
        # a crash the database throws such a snapshot away. Starting a new segment flushes
        # the one before, so only snapshots from before the newest segment are relied on.
        durable = [snapshot for snapshot in snapshots if segments and snapshot < segments[-1]]
        if len(durable) < FALLBACK:
            continue
        oldest_needed = durable[-FALLBACK]
        # A segment runs up to the start of the next one. The database refuses a snapshot
        # unless the log reaches back to it, so the segment holding it has to stay.
        for segment, following in zip(segments, segments[1:]):
            if following > oldest_needed:
                break
            (replica / "clog" / f"{segment:020}{INDEX}").unlink(missing_ok=True)
            (replica / "clog" / f"{segment:020}{LOG}").unlink()
        for snapshot in durable[:-KEPT]:
            shutil.rmtree(replica / "snapshots" / f"{snapshot:020}{SNAPSHOT}")


if __name__ == "__main__":
    command, folder = sys.argv[1:]
    {"configure": configure, "prune": prune}[command](Path(folder))
