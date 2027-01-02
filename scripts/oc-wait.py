#!/usr/bin/env python3
import argparse
import concurrent.futures
import json
import os
import re
import subprocess
import sys
import time

TITLE_RE = re.compile(
    r"^\[(worker|fixer|reviewer|formalizer|perf-demon|research|skill-maker)\] "
    r"[a-z0-9][a-z0-9._-]{1,47}: "
    r"[A-Za-z0-9][A-Za-z0-9 ._,/+-]{2,79}$"
)

DEFAULT_MODEL = {
    "providerID": "opencode-go",
    "id": "deepseek-v4.1-flash",
    "variant": "max",
}

DEFAULT_PERMS = [
    {"action": "*", "resource": "*", "effect": "allow"},
    {"action": "read", "resource": "*.env", "effect": "deny"},
    {"action": "read", "resource": "*.env.*", "effect": "deny"},
]


def oc_bin():
    return os.environ.get("OC_BIN", "opencode")


def oc_api(method, path, body=None, timeout=1800):
    if method.upper() == "DELETE" and "/api/session" in path:
        raise RuntimeError("deleting OpenCode sessions is prohibited")
    cmd = [oc_bin(), "api", method, path]
    if body is not None:
        cmd += ["-d", json.dumps(body)]
    proc = subprocess.run(cmd, capture_output=True, text=True, timeout=timeout)
    if proc.returncode != 0:
        raise RuntimeError(
            f"opencode api {method} {path} exit={proc.returncode}: {proc.stderr.strip()[:300]} {proc.stdout.strip()[:300]}"
        )
    if not proc.stdout.strip():
        return None
    return json.loads(proc.stdout)


def extract_text_items(items):
    texts = []
    for item in items or []:
        if isinstance(item, dict) and item.get("type") == "text" and isinstance(item.get("text"), str):
            if item["text"].strip():
                texts.append(item["text"])
    return texts


def extract_final_tail(messages, max_chars=800):
    if not messages:
        return ""
    items = messages.get("data", messages) if isinstance(messages, dict) else messages
    if not isinstance(items, list):
        return ""
    for msg in reversed(items):
        if not isinstance(msg, dict):
            continue
        role = msg.get("role") or (msg.get("info") or {}).get("role")
        if role not in (None, "assistant"):
            continue
        part_texts = extract_text_items(msg.get("parts"))
        if part_texts:
            return "\n".join(part_texts).strip()[-max_chars:]
        content = msg.get("content")
        if isinstance(content, list):
            content_texts = extract_text_items(content)
            if content_texts:
                return "\n".join(content_texts).strip()[-max_chars:]
        elif isinstance(content, str) and content.strip():
            return content.strip()[-max_chars:]
        if isinstance(msg.get("text"), str) and msg["text"].strip():
            return msg["text"].strip()[-max_chars:]
    return ""


def git_diff_stat(worktree):
    if not worktree or not os.path.isdir(worktree):
        return ""
    proc = subprocess.run(
        ["git", "-C", worktree, "diff", "--stat"],
        capture_output=True,
        text=True,
        timeout=30,
    )
    if proc.returncode != 0:
        return ""
    return proc.stdout.strip()


def is_wait_timeout(exc):
    if isinstance(exc, subprocess.TimeoutExpired):
        return True
    text = str(exc)
    return "TimeoutError" in text or "timed out" in text.lower()


def is_terminal_outcome(outcome):
    return outcome in ("succeeded", "failed", "cancelled", "completed", "error")


def wait_session(session_id, title="", worktree="", timeout=1800):
    status = "unknown"
    error = ""
    deadline = time.monotonic() + timeout
    try:
        while True:
            remaining = deadline - time.monotonic()
            if remaining <= 0:
                raise RuntimeError(f"session {session_id} wait timed out after {timeout}s")
            try:
                oc_api("POST", f"/api/experimental/session/{session_id}/wait", timeout=max(1, int(remaining)))
                break
            except Exception as exc:
                if not is_wait_timeout(exc):
                    raise
                if time.monotonic() >= deadline:
                    raise RuntimeError(f"session {session_id} wait timed out after {timeout}s") from exc
                probe = oc_api("GET", f"/api/session/{session_id}", timeout=60)
                probe_data = probe.get("data", probe) if isinstance(probe, dict) else {}
                if is_terminal_outcome(probe_data.get("outcome")):
                    break
        info = oc_api("GET", f"/api/session/{session_id}", timeout=60)
        data = info.get("data", info) if isinstance(info, dict) else {}
        status = data.get("outcome") or "idle"
        if not title:
            title = data.get("title") or ""
        if not worktree:
            worktree = (data.get("location") or {}).get("directory") or ""
    except Exception as exc:
        status = "error"
        error = str(exc)
    tail = ""
    try:
        msgs = oc_api("GET", f"/api/session/{session_id}/message", timeout=60)
        tail = extract_final_tail(msgs)
    except Exception as exc:
        if not error:
            error = str(exc)
    result = {
        "session_id": session_id,
        "title": title,
        "worktree": worktree,
        "status": status,
        "diff_stat": git_diff_stat(worktree),
        "final_message_tail": tail,
    }
    if error:
        result["error"] = error
    return result


def dispatch_one(spec, timeout):
    title = spec["title"]
    worktree = spec["worktree"]
    if "prompt_file" in spec:
        with open(spec["prompt_file"], "r", encoding="utf-8") as fh:
            prompt_text = fh.read()
    else:
        prompt_text = spec["prompt"]
    model = spec.get("model") or DEFAULT_MODEL
    agent = spec.get("agent") or "build"
    perms = spec.get("permissions") or DEFAULT_PERMS

    sess = oc_api(
        "POST",
        "/api/session",
        {
            "title": title,
            "agent": agent,
            "model": model,
            "location": {"directory": worktree},
            "permissions": perms,
        },
        timeout=60,
    )
    data = sess.get("data", sess) if isinstance(sess, dict) else {}
    session_id = data.get("id")
    if not session_id:
        raise RuntimeError(f"missing session id from POST /api/session for {title}")

    oc_api(
        "POST",
        f"/api/session/{session_id}/prompt",
        {"text": prompt_text, "delivery": "queue"},
        timeout=60,
    )
    return wait_session(session_id, title=title, worktree=worktree, timeout=timeout)


def validate_manifest(specs):
    if not isinstance(specs, list) or len(specs) == 0:
        return "manifest must be a non-empty JSON array"
    if len(specs) > 3:
        return "manifest exceeds max 3 concurrent OpenCode sessions"
    seen_worktrees = set()
    for idx, spec in enumerate(specs):
        if not isinstance(spec, dict):
            return f"manifest entry {idx} must be a JSON object"
        title = spec.get("title")
        if not isinstance(title, str) or not title.strip():
            return f"manifest entry {idx} must declare a non-empty 'title'"
        if not TITLE_RE.match(title):
            return (
                f"manifest entry '{title}' title must match "
                "'[<role>] <scope>: <short-summary>' "
                "(roles: worker, fixer, reviewer, formalizer, perf-demon, research, skill-maker)"
            )
        worktree = spec.get("worktree")
        if not isinstance(worktree, str) or not worktree.strip():
            return f"manifest entry '{title}' must declare a non-empty 'worktree'"
        resolved_wt = os.path.realpath(os.path.expanduser(worktree))
        if resolved_wt in seen_worktrees:
            return f"manifest entry '{title}' reuses worktree '{worktree}' (worktrees must be disjoint)"
        seen_worktrees.add(resolved_wt)
        has_prompt = isinstance(spec.get("prompt"), str) and spec["prompt"].strip()
        has_prompt_file = isinstance(spec.get("prompt_file"), str) and spec["prompt_file"].strip()
        if not has_prompt and not has_prompt_file:
            return f"manifest entry '{title}' must declare a non-empty 'prompt' or 'prompt_file'"
        problems = spec.get("problems")
        if (
            not isinstance(problems, list)
            or len(problems) < 1
            or len(problems) > 2
            or any(not isinstance(p, str) or not p.strip() for p in problems)
        ):
            return (
                f"manifest entry '{title}' must declare 1..2 non-empty 'problems' "
                "(max 2 problems per worker)"
            )
    return None


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--manifest", help="JSON file with list of {title, worktree, problems, prompt|prompt_file}")
    parser.add_argument("--wait-only", nargs="+", metavar="SESSION_ID")
    parser.add_argument("--timeout", type=int, default=1800)
    args = parser.parse_args()

    if bool(args.manifest) == bool(args.wait_only):
        print("usage: oc-wait.py (--manifest FILE | --wait-only ID ...)", file=sys.stderr)
        sys.exit(2)

    results = []
    if args.manifest:
        with open(args.manifest, "r", encoding="utf-8") as fh:
            specs = json.load(fh)
        err = validate_manifest(specs)
        if err:
            print(err, file=sys.stderr)
            sys.exit(2)
        with concurrent.futures.ThreadPoolExecutor(max_workers=len(specs)) as ex:
            futures = [ex.submit(dispatch_one, spec, args.timeout) for spec in specs]
            for fut in futures:
                try:
                    results.append(fut.result())
                except Exception as exc:
                    results.append({"status": "error", "error": str(exc)})
    else:
        with concurrent.futures.ThreadPoolExecutor(max_workers=min(len(args.wait_only), 8)) as ex:
            futures = [ex.submit(wait_session, sid, timeout=args.timeout) for sid in args.wait_only]
            for fut in futures:
                try:
                    results.append(fut.result())
                except Exception as exc:
                    results.append({"status": "error", "error": str(exc)})

    print(json.dumps(results, indent=2))
    failed = any(r.get("status") == "error" for r in results)
    sys.exit(1 if failed else 0)


if __name__ == "__main__":
    main()
