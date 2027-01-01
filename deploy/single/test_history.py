"""python3 deploy/single/test_history.py"""
import collections
import tempfile
import unittest
from pathlib import Path
from unittest import mock

import history


class HistoryTest(unittest.TestCase):
    def setUp(self):
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.data = Path(folder.name)
        self.replica = self.data / "replicas/1"
        (self.replica / "clog").mkdir(parents=True)
        (self.replica / "snapshots").mkdir()

    def fill(self, segments, snapshots, locked=()):
        for offset in segments:
            (self.replica / "clog" / f"{offset:020}.stdb.log").write_bytes(b"x" * 100)
            (self.replica / "clog" / f"{offset:020}.stdb.ofs").touch()
        for offset in snapshots:
            folder = self.replica / "snapshots" / f"{offset:020}.snapshot_dir"
            folder.mkdir()
            (folder / f"{offset:020}.snapshot_bsatn").touch()
        for offset in locked:
            (self.replica / "snapshots" / f"{offset:020}.lock").touch()

    def left(self):
        history.prune(self.data)
        return (history.numbered(self.replica / "clog", ".stdb.log"),
                history.numbered(self.replica / "snapshots", ".snapshot_dir"))

    def test_keeps_log_back_to_the_second_newest_settled_snapshot(self):
        self.fill([0, 100, 200, 300, 400], [0, 100, 200, 300, 400])
        self.assertEqual(self.left(), ([200, 300, 400], [100, 200, 300, 400]))

    def test_snapshots_ahead_of_the_disk_are_not_relied_on(self):
        self.fill([0, 100, 200, 300], [320, 330])
        self.assertEqual(self.left()[0], [0, 100, 200, 300])

    def test_keeps_the_segment_a_snapshot_falls_inside(self):
        self.fill([0, 100, 200, 300], [150, 250])
        self.assertEqual(self.left()[0], [100, 200, 300])

    def test_an_unfinished_snapshot_does_not_count(self):
        self.fill([0, 100, 200, 300], [100, 200], locked=[200])
        self.assertEqual(self.left()[0], [0, 100, 200, 300])

    def test_setting_is_added_once_and_only_with_room(self):
        self.fill([0], [])
        config = self.data / "config.toml"
        config.write_text("[logs]\n")
        room = collections.namedtuple("room", "free")
        with mock.patch.object(history.shutil, "disk_usage", return_value=room(10)):
            history.configure(self.data)
        self.assertEqual(config.read_text(), "[logs]\n")
        history.configure(self.data)
        once = config.read_text()
        history.configure(self.data)
        self.assertEqual(config.read_text(), once)
        self.assertIn("max-segment-size = 33554432", once)
        config.write_text("commitlog.max-segment-size = 5\n")
        history.configure(self.data)
        self.assertEqual(config.read_text(), "commitlog.max-segment-size = 5\n")


if __name__ == "__main__":
    unittest.main()
