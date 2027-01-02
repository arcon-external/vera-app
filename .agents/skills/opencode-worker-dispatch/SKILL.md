---
name: opencode-worker-dispatch
description: Dispatch fresh DeepSeek v4.1 Flash Max subagents via OpenCode API into isolated git worktrees with zero-token waiting. Load when Chief of Staff fans out coding tasks to OpenCode workers.
---

# OpenCode Worker Dispatch

## Constraints

- **Always spawn fresh sessions; never delete finished sessions.** Every new task calls `POST /api/session`. Never reuse a session and never call `DELETE /api/session/{id}` — the user opens and reads completed sessions directly in OpenCode.
- **Zero-token watching.** Launch `scripts/oc-dispatch.sh` as a single background command and end your turn to wait for the harness wakeup notification. Never poll `GET /api/session` in a loop.
- Cap parallelism at **3** concurrent workers. State exact worker count and disjoint file ownership per worker before launching.
- **Max 2 problems per worker** (enforced by `scripts/oc-wait.py`): when a task or review has >2 problems, split across multiple workers with disjoint file ownership (up to 3 concurrent; batch waves if >6).
- **Human-readable session titles & labels** (enforced by `scripts/oc-wait.py`): format every OpenCode session `title` as `[<role>] <scope>: <short-summary>` (roles: `worker`, `fixer`, `reviewer`, `formalizer`, `perf-demon`, `research`, `skill-maker`; match `<scope>` to the worktree slug so `agent-env.sh cleanup` also detects active sessions cleanly). In user chat, always refer to background work by human-readable labels, never raw internal task IDs.
- Give each worker its own worktree under `/home/tristan/dev/vera-wt/<slug>` from the integration clone. Never touch `/home/tristan/dev/vera-app`.
- Never use `git stash`. Serialize heavy builds/tests with `flock -o /home/tristan/dev/vera-agents/rc7/heavy.lock <cmd>`.

## 1. Prepare Isolated Worktrees

```bash
REPO=/home/tristan/dev/vera-app-rc3
WT="/home/tristan/dev/vera-wt/<slug>"
git -C "$REPO" worktree add --detach "$WT" <base-ref>
ln -s "$REPO/frontend/node_modules" "$WT/frontend/node_modules"
```

## 2. Write Manifest and Dispatch (Zero-Token Wait)

Write `/tmp/opencode/<batch>.json` (1 to 3 entries max):

```json
[
  {
    "title": "[worker] <slug>: <short-summary>",
    "worktree": "/home/tristan/dev/vera-wt/<slug>",
    "problems": ["<problem-1>", "<problem-2>"],
    "prompt_file": "/tmp/opencode/<slug>-brief.md"
  }
]
```

Run in the background (`WaitMsBeforeAsync: 500`, `NotificationTimeoutSeconds: 1200`), then end your turn with no polling:

```bash
scripts/oc-dispatch.sh --manifest /tmp/opencode/<batch>.json --timeout 1800
```

`scripts/oc-dispatch.sh` spawns fresh `opencode-go/deepseek-v4.1-flash#max` sessions (`agent: "build"`, allowing `*` except denying `*.env` / `*.env.*` reads), submits each prompt, blocks concurrently on `POST /api/experimental/session/{id}/wait`, never deletes any session, and prints a compact JSON summary (`session_id`, `title`, `worktree`, `status`, `diff_stat`, `final_message_tail`) when all finish.

To wait on already-created session IDs with zero tokens:

```bash
scripts/oc-dispatch.sh --wait-only <session-id-1> <session-id-2>
```

## 3. Required Worker Brief Rules

- **Detached implementation role:** implement only the scoped change; do not review or chase unrelated perf refactors.
- **Disjoint ownership:** edit only the explicitly listed files (plus co-located tests).
- **Environment & locking:** `source /home/tristan/dev/vera-agents/vera-env.sh`; wrap full suites/builds in `flock -o /home/tristan/dev/vera-agents/rc7/heavy.lock`.
- **Stop condition:** stop immediately once every success criterion is checked (pass or fail). Never commit or push.
- **Required report:** every command run with its direct exit code (never piped), criterion pass/fail evidence, and any dead ends.

## 4. Collect and Clean Up Worktrees Only

Inspect `git -C "$WT" status` and `git -C "$WT" diff` before integrating changes. Remove only the temporary worktree (keep the OpenCode session intact):

```bash
[ -L "$WT/frontend/node_modules" ] && unlink "$WT/frontend/node_modules"
git -C "$REPO" worktree remove --force "$WT"
```
