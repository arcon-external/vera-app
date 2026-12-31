---
name: ablation-eval
description: Run a blinded ablation experiment before keeping any new repo doc, rule, or skill prose. Load when adding, auditing, or pruning agent instructions.
---

# Instruction Ablation Evaluation

## 1. Classify Every Candidate Line First

Before running any experiment, sort every line of proposed or existing prose:

1. **Restates code or types** → delete immediately.
2. **Mechanically enforceable** → implement as a lint, type check, test, or CI guard first, then delete the prose.
3. **Irreducible judgment call** → keep as an ablation candidate.

## 2. Select Tasks and Preregister

1. Pick 1–2 real, representative repo tasks with objective automated probes and a 10-point rubric.
2. Write `prereg.md` **before** running any replicate. Record the exact tasks, probe commands, rubric, and prune rule:
   - Default prune rule: drop the larger instruction set unless `median(larger) >= median(smaller) + 2.0` **and** automated probe pass rate does not regress.

## 3. Build 3 Clean Condition Commits

Create three branches from the same base commit differing **only** in instruction/doc/skill prose:

- **Condition A:** full candidate instruction set.
- **Condition B:** domain-only subset.
- **Condition C:** minimal root instruction only (0 skills, 0 extra docs).

## 4. Run 3 Isolated Replicates per Condition per Task

Dispatch workers using `opencode-worker-dispatch`:

- Model: `opencode-go/deepseek-v4.1-flash#max`, `agent: "build"`, isolated git worktrees under `/home/tristan/dev/vera-wt/`, max **3** parallel.
- Run automated probes under `flock -o /home/tristan/dev/vera-agents/rc7/heavy.lock`.
- Wait on sessions with `scripts/oc-dispatch.sh` in the background (0 polling tokens) and never delete finished sessions.
- Workers must not commit; capture each worktree's full `git diff` plus untracked files.

## 5. Audit Transcripts and Export Blinded Bundles

1. Fetch `GET /api/session/{id}/context` and `GET /api/session/{id}/message` for every replicate. Record which files were auto-injected versus actually opened by tool calls; list every unopened file.
2. Write one blinded bundle per replicate (`CAND-01.txt`, `CAND-02.txt`, …) containing **only** the sanitized diff and probe output. Strip branch names, commit SHAs, worktree paths, and condition labels.
3. Save the secret `CAND-XX` → `(task, condition, replicate)` mapping in a separate file outside the blinded directory.

## 6. Blind Grade, Unblind, and Prune

1. Grade all `CAND-XX.txt` bundles with a fresh `Orchestrator (Neon)` Research Judge given **only** the blinded directory and rubric.
2. Unblind scores and compute per-condition medians and probe pass rates.
3. Delete every doc/rule/skill file that fails the preregistered prune rule **or** was opened in `0` replicates.
4. Convert every failure mode occurring in `>= 2` replicates into an automated test, lint, or CI check.

## 7. Clean Up

Keep every OpenCode session intact for inspection (never delete OpenCode sessions). Unlink symlinked `frontend/node_modules`, remove temporary worktrees (`git worktree remove --force`), and delete the 3 temporary condition branches.
