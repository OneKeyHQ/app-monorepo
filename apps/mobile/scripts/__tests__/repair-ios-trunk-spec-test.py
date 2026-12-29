"""Exercise the repair helper on temporary cache entries."""

import importlib.util
import os
import unittest
from contextlib import ExitStack
from pathlib import Path
from tempfile import TemporaryDirectory
from unittest.mock import patch


MODULE = importlib.util.spec_from_file_location(
    "repair_ios_trunk_spec",
    Path(__file__).resolve().parents[1] / "repair-ios-trunk-spec.py",
)
repair = importlib.util.module_from_spec(MODULE)
MODULE.loader.exec_module(repair)


class RepairTrunkSpecTest(unittest.TestCase):
    def setUp(self):
        directory = TemporaryDirectory()
        self.addCleanup(directory.cleanup)
        self.root = Path(directory.name).resolve()
        self.trunk = self.root / "trunk"
        self.components = ("Specs", "pod", "1.0")
        self.version = self.trunk.joinpath(*self.components)
        self.version.mkdir(parents=True, mode=0o770)
        self.spec = self.version / "Pod.podspec.json"
        self.etag = self.version / "Pod.podspec.json.etag"
        self.unrelated = self.version / "other.json"
        self.spec.write_text("{", encoding="utf-8")
        self.etag.write_text("validator", encoding="utf-8")
        self.unrelated.write_text("other entry", encoding="utf-8")
        self.outside = self.root / self.spec.name
        self.outside.write_text("outside entry", encoding="utf-8")
        (self.trunk / "CocoaPods-version.yml").write_text(
            "prefix_lengths: [1]\n", encoding="utf-8"
        )
        with ExitStack() as stack:
            _, _, _, metadata = repair.inspect_trunk(stack, str(self.trunk))
        self.snapshot = metadata["snapshot"]

    def run_repair(self):
        with ExitStack() as stack:
            return repair.repair_spec(
                stack, str(self.trunk), self.snapshot, self.spec.name, self.components
            )

    def assert_preserved(self, spec, etag, unrelated, contents="{"):
        self.assertEqual(spec.read_text(), contents)
        self.assertEqual(etag.read_text(), "validator")
        self.assertEqual(unrelated.read_text(), "other entry")
        self.assertEqual(self.outside.read_text(), "outside entry")

    def change_after_read(self, change):
        read_bytes = repair.read_bytes

        def read(descriptor):
            contents = read_bytes(descriptor)
            if contents == b"{":
                change()
            return contents

        with patch.object(repair, "read_bytes", side_effect=read):
            with self.assertRaises(repair.UnsafeCacheEntry):
                self.run_repair()

    def replace_directory(self, directory):
        saved_version = directory.with_suffix(".saved") / self.version.relative_to(
            directory
        )

        def change():
            directory.rename(directory.with_suffix(".saved"))
            self.version.mkdir(parents=True)
            self.spec.write_text("new entry", encoding="utf-8")

        self.change_after_read(change)
        self.assert_preserved(
            saved_version / self.spec.name,
            saved_version / self.etag.name,
            saved_version / self.unrelated.name,
        )
        self.assertEqual(self.spec.read_text(), "new entry")

    def test_rejects_replaced_version_directory(self):
        self.replace_directory(self.version)

    def test_rejects_replaced_ancestor(self):
        self.replace_directory(self.version.parent)

    def test_rejects_replaced_spec(self):
        def change():
            self.spec.rename(self.spec.with_suffix(".saved"))
            self.spec.write_text('{"name":"Pod"}', encoding="utf-8")

        self.change_after_read(change)
        self.assert_preserved(self.spec, self.etag, self.unrelated, '{"name":"Pod"}')
        self.assertEqual(self.spec.with_suffix(".saved").read_text(), "{")

    def test_rejects_replaced_etag(self):
        def change():
            self.etag.rename(self.etag.with_suffix(".saved"))
            self.etag.write_text("new validator", encoding="utf-8")

        self.change_after_read(change)
        self.assert_preserved(self.spec, self.etag.with_suffix(".saved"), self.unrelated)
        self.assertEqual(self.etag.read_text(), "new validator")

    def test_rejects_spec_changed_in_place(self):
        valid_spec = '{"name":"Pod"}'
        self.change_after_read(
            lambda: self.spec.write_text(valid_spec, encoding="utf-8")
        )
        self.assert_preserved(self.spec, self.etag, self.unrelated, valid_spec)

    def test_rejects_metadata_changed_since_inspection(self):
        (self.trunk / "CocoaPods-version.yml").write_text(
            "prefix_lengths: [2, 2]\n", encoding="utf-8"
        )
        with self.assertRaises(repair.UnsafeCacheEntry):
            self.run_repair()
        self.assert_preserved(self.spec, self.etag, self.unrelated)

    def test_retries_missing_spec_without_removing_validator(self):
        self.spec.unlink()
        self.assertEqual(self.run_repair(), "retry")
        self.assertFalse(self.spec.exists())
        self.assertEqual(self.etag.read_text(), "validator")

    def test_rejects_other_users_version_directory(self):
        with patch.object(os, "getuid", return_value=os.getuid() + 1):
            self.assertEqual(self.run_repair(), "foreign-owner")
        self.assert_preserved(self.spec, self.etag, self.unrelated)

    def test_unlinks_only_etag_then_corrupt_spec(self):
        unlink = os.unlink
        removed = []

        def record(name, *, dir_fd):
            self.assertTrue(self.spec.exists())
            self.assertEqual(os.fstat(dir_fd).st_ino, self.version.stat().st_ino)
            removed.append(name)
            unlink(name, dir_fd=dir_fd)

        with patch.object(os, "unlink", side_effect=record):
            self.assertEqual(self.run_repair(), "retry")
        self.assertEqual(removed, [self.etag.name, self.spec.name])
        self.assertFalse(self.spec.exists())
        self.assertFalse(self.etag.exists())
        self.assertEqual(self.unrelated.read_text(), "other entry")
        self.assertEqual(self.outside.read_text(), "outside entry")


if __name__ == "__main__":
    unittest.main()
