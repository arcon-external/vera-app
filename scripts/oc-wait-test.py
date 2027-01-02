#!/usr/bin/env python3
import importlib.util
import json
import os
import subprocess
import sys
import tempfile
import unittest

SCRIPT_PATH = os.path.join(os.path.dirname(os.path.abspath(__file__)), "oc-wait.py")

SPEC = importlib.util.spec_from_file_location("oc_wait", SCRIPT_PATH)
OC_WAIT = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(OC_WAIT)


def entry(title, worktree, problems, prompt="do work"):
    item = {"title": title, "worktree": worktree, "prompt": prompt}
    if problems is not None:
        item["problems"] = problems
    return item


def run_cli(manifest_data):
    with tempfile.NamedTemporaryFile("w", suffix=".json", delete=False, encoding="utf-8") as fh:
        json.dump(manifest_data, fh)
        path = fh.name
    try:
        return subprocess.run(
            [sys.executable, SCRIPT_PATH, "--manifest", path],
            capture_output=True,
            text=True,
        )
    finally:
        os.unlink(path)


class ValidateManifestTest(unittest.TestCase):
    def test_valid_one_and_two_problems(self):
        specs = [
            entry("[worker] wt-a: fix one", "/tmp/wt-a", ["fix-1"]),
            entry("[fixer] wt-b: fix two and three", "/tmp/wt-b", ["fix-2", "fix-3"]),
        ]
        self.assertIsNone(OC_WAIT.validate_manifest(specs))

    def test_rejects_empty_array(self):
        proc = run_cli([])
        self.assertEqual(proc.returncode, 2)
        self.assertIn("non-empty JSON array", proc.stderr)

    def test_rejects_more_than_three_entries(self):
        specs = [entry(f"[worker] wt-{i}: handle item {i}", f"/tmp/wt-{i}", [f"p-{i}"]) for i in range(4)]
        proc = run_cli(specs)
        self.assertEqual(proc.returncode, 2)
        self.assertIn("max 3 concurrent", proc.stderr)

    def test_rejects_missing_problems(self):
        proc = run_cli([entry("[worker] wt-a: fix one", "/tmp/wt-a", None)])
        self.assertEqual(proc.returncode, 2)
        self.assertIn("max 2 problems per worker", proc.stderr)

    def test_rejects_empty_problems(self):
        proc = run_cli([entry("[worker] wt-a: fix one", "/tmp/wt-a", [])])
        self.assertEqual(proc.returncode, 2)
        self.assertIn("max 2 problems per worker", proc.stderr)

    def test_rejects_three_problems(self):
        proc = run_cli([entry("[worker] wt-a: fix three", "/tmp/wt-a", ["p1", "p2", "p3"])])
        self.assertEqual(proc.returncode, 2)
        self.assertIn("max 2 problems per worker", proc.stderr)

    def test_rejects_blank_and_non_string_problem(self):
        for bad in (["p1", "  "], ["p1", 42], [""]):
            proc = run_cli([entry("[worker] wt-a: fix one", "/tmp/wt-a", bad)])
            self.assertEqual(proc.returncode, 2)
            self.assertIn("max 2 problems per worker", proc.stderr)

    def test_rejects_duplicate_worktree(self):
        specs = [
            entry("[worker] wt-a: fix one", "/tmp/wt-shared", ["p1"]),
            entry("[worker] wt-b: fix two", "/tmp/wt-shared", ["p2"]),
        ]
        proc = run_cli(specs)
        self.assertEqual(proc.returncode, 2)
        self.assertIn("worktrees must be disjoint", proc.stderr)

    def test_rejects_bad_titles(self):
        for bad in (
            "phase1a-org-schema",
            "[coder] wt-a: fix one",
            "[worker] wt-a: x",
        ):
            proc = run_cli([entry(bad, "/tmp/wt-a", ["p1"])])
            self.assertEqual(proc.returncode, 2)
            self.assertIn("title must match", proc.stderr)


if __name__ == "__main__":
    unittest.main()
