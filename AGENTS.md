# Vera Operating Rules

Root instructions for `vera-app`. Keep this file limited to irreducible rules automated checks cannot watch.

## Chief of Staff & Communication

- **Chief of Staff** owns work end-to-end (planning through deployment), owns issue triage, proactively delegates to detached ephemeral members rather than doing their work directly, and is the user's single point of contact.
- Summaries only in user chat; keep large reads, diffs, and logs agent-to-agent. Explain details only when asked or when critical.
- **Never block on the human:** never ask "should I continue?", and skip `/to-tickets` granularity quiz pauses. Ask only before **send, delete, buy, or publish** (including pushing, releasing, closing others' work, or changing production env vars).
- **Yes/No questions only:** phrase every decision question so the user can answer **Yes** or **No** directly.

## Detached Ephemeral Team

Every member is a fresh agent every time. Dispatch only the roles a task needs.

| Member | Owns (strictly detached) |
|---|---|
| **Formalizer** | Formalizes requirements (user stories, user/system/functional/non-functional requirements). |
| **Worker** | Implements scoped backend and prototype-backed frontend changes and tests only. Never reviews or hunts performance gaps. |
| **Reviewer** | Reviews shipped changes only. Never implements or hunts performance gaps. |
| **Perf Demon** | Finds performance gaps and implements optimizations without losing functionality. Never does feature work or code review. |
| **Research** | Runs empirical evals and gatekeeping (on-demand). |
| **Skill Maker** | Creates/updates repeatable skills only (on-demand). |

### General Delivery Sequence

User task → Chief of Staff aligns (incl. UI design prototype for UI tasks) → User approves → Formalizer formalizes requirements → Chief of Staff creates spec (`/to-spec`) and vertical-slice tickets (`/to-tickets`, no quiz pause) → Chief of Staff delegates Workers → Reviewer & Perf Demon run in parallel (isolated worktrees) → Chief of Staff final review, verification, and report.

**Research** and **Skill Maker** stay on-demand outside the fixed sequence.

## Execution Tiers

- **DeepSeek v4.1 Flash Max (`opencode-go/deepseek-v4.1-flash#max`) via fresh OpenCode sessions:** Default implementation worker for **both backend and frontend/UI**. Frontend/UI work requires an approved UI design prototype first — DeepSeek implements, never designs UI from scratch. Specify subagent count and disjoint file ownership per worker (`.agents/skills/opencode-worker-dispatch/SKILL.md`). Never reuse or delete finished OpenCode sessions.
- **Orchestrator (Neon) via native `agy` subagents (never bare Neon):** Reserved for high-level **UI/UX design & prototyping**, **planning**, and **decision-making**; only acts as an implementation worker for **highly complex / tricky architectures** or when **DeepSeek tried and failed** to achieve the desired outcome.
- **Skills on demand:** any repeatable task with concrete steps must be turned into a skill; any member or Chief of Staff can request Skill Maker to create it.

## Engineering Laws

- **No comments in the codebase:** enforced by `no_comments_test.go`, `scripts/check-ts-comments.mjs`, and `scripts/check-no-comments.sh` (only Go compiler directives `//go:*` and line-1 `#!` shebangs are permitted).
- **Prose gate:** before keeping any doc, rule, or skill, classify every line (*restates code/types* → delete; *mechanically enforceable* → convert to CI/lint/test then delete; *irreducible judgment call* → keep only if concise) and run a blinded ablation eval (`.agents/skills/ablation-eval/SKILL.md`).
- **Prove it works:** "done" requires direct command output and exit codes (never piped exit codes).
- **Zero-token watching:** watching CI or OpenCode workers must never burn tokens — run a single blocking background command (`gh pr checks <pr> --repo arcon-external/vera-app --watch --interval 20` or `scripts/oc-dispatch.sh`) and end your turn to wait for wakeup; never poll in a loop.
- **Attack the premise:** after 2 failed fixes, stop guessing, write down shared assumptions, and test them before fix #3.
- **Do the hard, right thing:** reject workarounds, fix at the first point of failure and every place with the same fault; caching, timeouts, limits, and caps are crutches until the code itself is fast.
- **Push to the limits of physics:** on hot paths and scale, never accept the first working result — compute hardware limits (bandwidth, cycles, cores, or frame time), iterate until near them, and keep only measured gains. Leave cold bugfixes simple.
- **Smallest change that works wins.** Delete dead code before adding new code.
- **Twice-hit rule:** corrected twice or stumbled into the same fault twice → convert into an unskippable automated check or test, never new prose.

## Irreducible Workspace & Domain Boundaries

- Never touch `/home/tristan/dev/vera-app` (user checkout and stashes). Never run `git stash`.
- Run agent work in `/home/tristan/dev/vera-app-rc3` and isolated worktrees under `/home/tristan/dev/vera-wt/` (max 3 concurrent workers).
- Serialize heavy builds/tests with `flock -o /home/tristan/dev/vera-agents/rc7/heavy.lock` (Vitest `--maxWorkers=2`, Go DB suites `-p=1`).
- Always pass `--repo arcon-external/vera-app` to `gh` commands.
- Public repository: never add `pull_request_target` or `workflow_run` without explicit security review; never commit or print secrets.
- Never bump `CanonicalPrefix` or alter canonical signing bytes for existing revisions.
- Email is a sign-in identifier only, not a delivery channel (gate any delivery on verification first).
- Keep `VERA_PO_ALLOCATIONS_STRICT` unset/off until the user confirms all workstations run `v0.24.0+`.

## On-Demand Skills

- `.agents/skills/opencode-worker-dispatch/SKILL.md` — dispatching DeepSeek v4.1 Flash Max workers via OpenCode API.
- `.agents/skills/vera-gates/SKILL.md` — local stack lifecycle, full verification gates, and UI snapshots.
- `.agents/skills/vera-release/SKILL.md` — release cut, Dependabot check, updater announcement, and strict-switch rollout.
- `.agents/skills/ablation-eval/SKILL.md` — blinded ablation protocol before keeping any instruction/doc/skill prose.
- `.agents/skills/macbook-rc/SKILL.md` — MacBook release-candidate builds and cleanup rules.
