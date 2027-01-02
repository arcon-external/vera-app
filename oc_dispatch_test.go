package main

import (
	"encoding/json"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"testing"
)

func TestOCWaitDispatchesFreshWithoutDelete(t *testing.T) {
	tmp := t.TempDir()
	logPath := filepath.Join(tmp, "calls.log")
	fakeOC := filepath.Join(tmp, "fake-opencode")
	script := `#!/usr/bin/env python3
import json, os, sys, time
log_path = os.environ["FAKE_OC_LOG"]
method, path = sys.argv[2], sys.argv[3]
with open(log_path, "a") as fh:
    fh.write(f"{method} {path}\n")
if method == "DELETE":
    sys.exit(99)
if method == "POST" and path == "/api/session":
    body = json.loads(sys.argv[5])
    sid = "ses_" + body["title"].replace(" ", "_")
    print(json.dumps({"data": {"id": sid, "title": body["title"], "location": body["location"]}}))
elif method == "POST" and path.endswith("/prompt"):
    print(json.dumps({"ok": True}))
elif method == "POST" and path.endswith("/wait"):
    time.sleep(0.05)
elif method == "GET" and path.startswith("/api/session/") and not path.endswith("/message"):
    sid = path.rsplit("/", 1)[-1]
    print(json.dumps({"data": {"id": sid, "title": sid, "outcome": "succeeded", "location": {"directory": ""}}}))
elif method == "GET" and path.endswith("/message"):
    print(json.dumps({"data": [{"role": "assistant", "parts": [{"type": "text", "text": "completed cleanly"}]}]}))
else:
    sys.exit(2)
`
	if err := os.WriteFile(fakeOC, []byte(script), 0o755); err != nil {
		t.Fatalf("write fake oc: %v", err)
	}

	wtA := filepath.Join(tmp, "wt-a")
	wtB := filepath.Join(tmp, "wt-b")
	if err := os.MkdirAll(wtA, 0o755); err != nil {
		t.Fatalf("mkdir wt-a: %v", err)
	}
	if err := os.MkdirAll(wtB, 0o755); err != nil {
		t.Fatalf("mkdir wt-b: %v", err)
	}
	manifest := filepath.Join(tmp, "manifest.json")
	specs := []map[string]any{
		{"title": "[worker] wt-a: run task a", "worktree": wtA, "problems": []string{"task a"}, "prompt": "task a"},
		{"title": "[worker] wt-b: run task b", "worktree": wtB, "problems": []string{"task b"}, "prompt": "task b"},
	}
	rawManifest, err := json.Marshal(specs)
	if err != nil {
		t.Fatalf("marshal manifest: %v", err)
	}
	if err := os.WriteFile(manifest, rawManifest, 0o644); err != nil {
		t.Fatalf("write manifest: %v", err)
	}

	cmd := exec.Command("bash", "scripts/oc-dispatch.sh", "--manifest", manifest)
	cmd.Env = append(os.Environ(), "OC_BIN="+fakeOC, "FAKE_OC_LOG="+logPath)
	out, err := cmd.CombinedOutput()
	if err != nil {
		t.Fatalf("oc-dispatch failed: %v\n%s", err, out)
	}

	var results []map[string]any
	if err := json.Unmarshal(out, &results); err != nil {
		t.Fatalf("decode output: %v\n%s", err, out)
	}
	if len(results) != 2 {
		t.Fatalf("want 2 results, got %d", len(results))
	}
	for _, r := range results {
		if r["status"] != "succeeded" {
			t.Fatalf("want succeeded status, got %v", r)
		}
		if r["final_message_tail"] != "completed cleanly" {
			t.Fatalf("want final_message_tail, got %v", r)
		}
	}

	callsRaw, err := os.ReadFile(logPath)
	if err != nil {
		t.Fatalf("read log: %v", err)
	}
	calls := string(callsRaw)
	if strings.Contains(calls, "DELETE") {
		t.Fatalf("unexpected DELETE call:\n%s", calls)
	}
	if strings.Count(calls, "POST /api/session\n") != 2 {
		t.Fatalf("expected 2 fresh session creations:\n%s", calls)
	}
	if strings.Count(calls, "/wait") != 2 {
		t.Fatalf("expected 2 wait calls:\n%s", calls)
	}
}
