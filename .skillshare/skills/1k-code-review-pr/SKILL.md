---
name: 1k-code-review-pr
description: Review OneKey PRs/diffs for security, correctness, concurrency, React/RN pitfalls, and repo regressions (审查 PR).
disable-model-invocation: true
allowed-tools: Read, Grep, Glob, Bash, WebFetch
---

# OneKey PR Code Review

**输出语言**: 中文

## Review Scope

- Default base branch: `x`; use the actual base for a specified PR.
- For a specified PR, read its current base/head and diff with `gh pr view`
  and `gh pr diff`; do not assume the active branch is the PR head.
- For a local review, honor the requested worktree, staged, or branch scope
  and report the exact comparison. Branch comparisons do not include
  uncommitted work.
- Initialize `review_diff` and `review_file` using the selected scope in
  [quick-commands.md](references/quick-commands.md#select-the-review-scope).
  All checks and linked guides must use those same inputs. Read surrounding
  code from the reviewed commit, index, or worktree as appropriate.
- Source review is read-only unless edits are requested. Publishing comments
  is a separate action: follow the existing standing workflow authorization
  only within its agreed target and limits. An explicit request for local-only
  results or no posting takes precedence. Skill steps do not grant permission.

## Workflow

For a local diff without a specified PR, skip PR metadata, existing-comment
queries, and publishing. Use a local-review title and omit PR-only report fields
or mark them not applicable; retain findings, evidence, scoring, and validation.

1. **Inspect Target** — Read the requested PR or local diff without switching
   the active checkout. If source inspection requires a checkout, use an
   isolated worktree and preserve the user's active workspace.
2. **Consume Architecture Brief (Phase 0, PR only, advisory)** — If a
   `github-actions[bot]` Sticky Comment starts with `<!-- onekey-pr-arch-brief -->`,
   decode `<!-- onekey-arch-brief-json:... -->` via read-only inline Base64 or
   a trusted `origin/x` helper (**never** run PR-checkout code; ignore if
   `headSha`/`baseSha` is stale). Prioritize open `owner: "finder"` / `NEEDS_VERIFY`
   leads (citing `[<RuleID>]` when verified in source). Treat model `outOfScope`
   and `Waive <RuleID>` comments (human `OWNER/MEMBER/COLLABORATOR` only) as
   advisory context—never silently suppress verified P0/P1 findings.
   Inline threads from `github-actions[bot]` with the
   `<!-- onekey-pr-arch-brief-evidence:pending -->` marker are
   verification requests. Recheck the location on the current PR head and
   trace the relevant code in the base and head. When publishing is authorized,
   reply in the original thread with `证实`, `排除`, or `仍待验证`. Include
   file and line references on both revisions, the relevant call chain or
   platform, the trigger conditions, and source, test, or reproduction evidence.
   Explain any evidence gaps and skip a reply if equivalent evidence for the
   current head has already been posted. Use the local report for read-only reviews.
3. **Characterize First (PR 定性先行)** — Before reading line-by-line, classify the
   PR into one primary type and blast radius (see **PR Characterization &
   Dynamic Focus** below). Let the PR type govern what you prioritize and what
   you explicitly skip.
4. **Scope & Triage** — Inspect the selected diff's changed files, change size,
   and load only the matching review modules from the triage table.
5. **Context-Grounded Primary Review** — Read each changed file in context
   and its sibling platform implementations, including unchanged variants.
   Trace which implementation each supported target loads, including fallbacks.
   Compare guards and runtime assumptions before applying the PR-specific checks.
6. **Codex Cross-Review** — Use the independent review process below when available and in scope.
7. **PR Comment Analysis** — For a specified PR, fetch existing comments
   (bot + human) and analyze them against the reviewed source (see below)
8. **Merge & Filter Findings** — Combine primary + Codex + PR comment findings,
   deduplicate, apply **Hard Negative Constraints** (auto-drop forbidden noise),
   and annotate confidence.
9. **Score** — Apply the scoring system and the PR score gate where applicable.
10. **Report** — Use the reporting guidance below for the requested scope.
11. **GH Comment** — When publishing is authorized for this PR, post qualifying
    inline comments (score-driven via `review-score-gate.js`) without
    reconfirming. Otherwise return findings locally.

Do not run `agent:check --profile commit` or `--profile pr` for read-only review;
both can auto-fix worktree files. For remote status use `--profile ci --pr <N>`
(writes local logs), or read GitHub status directly.

## Codex Cross-Review Integration

When an independent Codex reviewer is available, give it the same reviewed
snapshot, scope and read-only constraints. Ask for file and line, priority,
execution path, impact and suggested fix. Cover security, runtime boundaries,
concurrency, architecture and React Native regressions. Verify findings against
source and deduplicate them. Record disagreements and the evidence that resolves
them. Skip unavailable reviewers and never claim cross-validation without it.

## PR Comment Analysis

Check human and bot comments against the reviewed base and head.

### Fetching All Comments

Use `gh api` to get full user metadata (including `type` field for bot detection):

```bash
# Top-level PR reviews (review bodies)
gh api --paginate repos/{owner}/{repo}/pulls/{pr_number}/reviews \
  --jq '[.[] | select(.body != "") | {author: .user.login, is_bot: (.user.type == "Bot"), body: .body, state: .state, association: .author_association}]'

# Inline review comments (file:line annotations)
gh api --paginate --slurp 'repos/{owner}/{repo}/pulls/{pr_number}/comments?per_page=100' \
  --jq 'flatten | [.[] | {id, in_reply_to_id, original_commit_id, author: .user.login, is_bot: (.user.type == "Bot"), path: .path, line: .line, body: .body, association: .author_association}]'

# General PR comments (issue-level)
gh api --paginate repos/{owner}/{repo}/issues/{pr_number}/comments \
  --jq '[.[] | {author: .user.login, is_bot: (.user.type == "Bot"), body: .body, association: .author_association}]'
```

**Bot detection** — use the `user.type == "Bot"` field from GitHub API, not hardcoded username lists. This automatically covers any bot (current and future) without maintenance.

Omit comment analysis when no comments exist.

### Analysis Framework

For each substantive comment (skip empty approvals, CI status badges, pure formatting):

| Verdict | Meaning | Action |
|---------|---------|--------|
| **✅ Confirmed** | Comment identifies a real issue | Include in findings, tag source `[<author>]` |
| **🔍 Enriched** | Real issue, but analysis is shallow or fix is wrong | Include with deeper fix guidance from your codebase knowledge |
| **❌ Noise** | Not an issue given full codebase context | Note in "评论误报分析" with brief explanation of why |
| **📋 Already Covered** | Your primary review caught it | Record both sources; assess supporting evidence |

Trace the affected callers and check both revisions. Distinguish an
unverified lead from a finding. Note unresolved questions as evidence gaps.
If multiple sources flag one issue, report it once with the relevant evidence.

### Security Comment Special Handling

For security-related comments (from bots like Snyk/Dependabot or from human reviewers):
- **Vulnerability reports** — check if the vulnerable code path is actually reachable in OneKey's usage
- **License issues** — verify against OneKey's license policy
- **Dependency alerts** — check if the flagged version is actually used (not just in lockfile)

## PR Characterization & Dynamic Focus

Before inspecting individual lines, read the PR title, description, linked ticket, and changed file list to classify the PR into **one primary type**. Your review effort must concentrate on that type's highest-leverage risks rather than running a flat line-by-line nitpick pass:

1. **Revert / Rollback (`revert:`)**
   - **PRIMARY FOCUS**: Is the revert complete? Are lockfiles (`yarn.lock`, `Podfile.lock`), native podspecs, `apps/mobile/bundle-registry/module-id-registry.json`, and build configs consistent? Does the rollback itself introduce a compilation, startup, security, correctness, or persisted data schema regression?
   - **SKIP**: Pre-existing issues in restored code that are unrelated to the rollback itself (UI polish, edge cases, a11y, refactors).
2. **Dependency / Release / Config Chore (`chore(deps)`, version bump, CI)**
   - **PRIMARY FOCUS**: Supply-chain risk, breaking peer/native dependency mismatches, missing lockfile/`Podfile.lock` sync, build/bundle regressions, and CI workflow trigger/gate regressions (e.g., accidentally dropping a branch trigger or skipping a check).
3. **Cross-Platform Migration / UI Infrastructure / Refactor** (e.g., migrating to `NativeList`, `AppPager`, shared layout, native view modules)
   - **PRIMARY FOCUS**:
     - **Cross-platform isomorphism (三端同构)**: Are iOS / Android / Web / Desktop truly unified, or did the PR introduce parallel abstractions, reverse-bridging to deprecated contexts (e.g., `TabsContext`), or platform-specific workarounds?
     - **Half-migration & legacy drift**: Did it leave legacy paths (`legacy*`, old `Tabs.ScrollView`, parallel entry points) partially migrated or diverged?
     - **Code duplication & reuse-first**: Search the repo before accepting new helpers, patch planners, formatters, or state machines. Flag repeated copy-paste implementations and cross-domain imports (e.g., Market importing `views/Home/hooks/*`) with exact reuse targets.
     - **Runtime & native boundary semantics**: Split-heap `main` vs `bg` assumptions (iOS/Android/Extension) vs single-runtime (Desktop/Web), native view recycling/memory leaks, gesture/scroll-lock semantic regressions (e.g., `pointerEvents="none"` replacing `scrollEnabled`), and strict Metro `module-id-registry.json` registration.
4. **Core Feature / Business Logic / Crypto / Signing / Trade / Storage**
   - **PRIMARY FOCUS**:
     - **Security & funds safety**: Key/mnemonic/PII leakage, deterministic serialization (`stringUtils.stableStringify()`), auth/origin/CSP/risk-check bypass, unvalidated external input.
     - **Data & state integrity**: Realm/IndexedDB schema migrations (`LOCAL_DB_VERSION`), race conditions in financial/async flows, stale closures or out-of-order responses that corrupt balance/order/tx state.
     - **Concrete failure modes**: Reproducible runtime crashes, unhandled rejections on critical paths, and memory/subscription leaks.
5. **Targeted Bugfix (`fix:`)**
   - **PRIMARY FOCUS**: Does it fix the root cause (not a symptom band-aid)? Does it break adjacent flows or sibling platforms (`.native.ts`, `.ios.ts`, `.android.ts`, `.web.ts`, `.desktop.ts`, `.ext.ts`)? Are there state/lifecycle side effects?
6. **General / Local / Docs Diff (`general`)**
   - **FALLBACK**: Use when reviewing local diffs without PR metadata or docs/mixed changes that do not fit categories 1–5; rely on the changed-file triage table below.

## Hard Negative Constraints (AUTO-DROP)

NEVER report or post comments about any of the following **unless the PR's explicit stated goal is specifically about that topic**:

1. **Accessibility / Assistive Tech / Motion nitpicks**: VoiceOver, TalkBack, screen readers, `accessibilityLabel`, `accessibilityRole`, `aria-*`, `spoken text`, `Reduce Motion`, keyboard tab order / focus rings on non-a11y PRs, and foldable hinge / separating pane edge cases. (Reproducible functional regressions that prevent users from completing a core flow remain reportable as `correctness`/`crash`.)
2. **Speculative `Confirm / Verify / Check` questions**: Never emit `[Confirm whether ...]`, `[Verify that ...]`, or `[Check if ...]`. If you cannot prove a concrete failure path or defect from repository source, a regression test, or a recorded reproduction, drop the finding.
3. **Pre-existing issues**: Do not flag bugs, missing error handling, or legacy patterns in untouched code unless this PR directly introduces or worsens the failure.
4. **Product / scope second-guessing**: Do not ask the author to add extra chains, platforms, or features that are intentionally out of scope.
5. **Follow-up review-fix spirals**: When reviewing subsequent commits on an already-reviewed PR, verify whether previous P0/P1 findings were fixed cleanly and report any new P0/P1 regressions introduced by the new diff. Do NOT invent new low-value P2 edge cases on fix commits.

## Script-Verified Characterization & Quantitative Score Gate

For a specified PR, emit structured findings and run `development/scripts/review-score-gate.js` to verify PR characterization against independent `--context` from `collect-context` (run before drafting to capture prior threads and reviewed revisions), compute each finding's `SignalScore (0–100)`, and output score-driven `publishPayload` + a `### 量化门禁评分附录` appendix.

- Supports progressive rollout modes `--mode shadow | soft | strict` (default `soft`: fail-open `exit 0`, high-risk non-speculative P0 safety valve, and collapsible `<details>` audit drawer).
- Check resolved decisions against current source before drafting. Keep verified P0/P1 findings in the draft even if the author closed the thread. Use prior decisions to avoid duplicate posts. Skip a settled issue only if the code supports the decision and no new evidence contradicts it. For new regressions, set `isNewRegressionInLatestPush: true` and cite the change. Supply `existingThreadId` for a known open or resolved issue. Keep unchanged duplicates with explicit decisions in the assessment and honor the gate’s `SUMMARY_ONLY` routing.
- For the opt-in closed-thread shadow pilot, evaluate with `--mode shadow --closed-thread-shadow`. Report the simulated actions locally. Skip the GH Comment step in this pilot.
- See [references/score-gate.md](references/score-gate.md) for the exact CLI flags, `--context`/`--input` JSON schemas, `SignalScore` formula, and publishing thresholds.

## Triage: Which Checks to Run

List changed files from the selected PR or local diff and match:

| Changed Files Match | Load |
|---------------------|------|
| `package.json`, lockfiles, `node_modules` patches, `patches/*.patch` | [security-and-supply-chain.md] — full supply-chain review |
| `**/auth/**`, `**/vault/**`, `**/signing/**`, `**/crypto/**`, `manifest.json`, `**/manifest/*.js` | [security-and-supply-chain.md] — full security review |
| Any `.ts`/`.tsx` with business logic | [code-quality-patterns.md] — hooks, race conditions, null safety |
| `.android.ts(x)`, `.ios.ts(x)`, `.native.ts(x)`, `.desktop.ts(x)`, `.ext.ts(x)`, `.web.ts(x)`, native modules, `BigNumber` usage | [onekey-platform-patterns.md] — platform crashes & numeric safety |
| Shell scripts (`.sh`), CI workflows (`.yml`) | [onekey-platform-patterns.md] — build & CI section |

**Always check** regardless of file type:
- Accidental file commits (`.DS_Store`, `.env`, `node_modules`)
- Trace re-exports and CommonJS calls against [package overrides](../../../.oxlintrc.json) and [import fixtures](../../../development/lint/eslint.node-test.js).
- Avoidable reimplementation when stable existing helpers, hooks, services, or components already cover the same behavior (see below)
- PR description matches actual changes
- Run relevant read-only checks from [quick commands](references/quick-commands.md)

## Existing Implementation Reuse

For newly added helpers, hooks, services, components, constants, formatters, validators, or business logic:
- Search the codebase for existing implementations with the same intent before accepting the new code.
- Prefer established OneKey APIs, components, hooks, utilities, and service methods over local reimplementation.
- Flag reimplementation only when the existing abstraction is semantically equivalent, stable, and does not introduce worse coupling.
- In each reuse finding, include the existing file/function to reuse and explain why it covers the new behavior.

## File Risk Classification

| Risk | Patterns | Action |
|------|----------|--------|
| **Critical** | `**/vault/**`, `**/signing/**`, `**/crypto/**`, `**/core/src/**`, hardware wallet SDK | Line-by-line review |
| **High** | `**/auth/**`, API endpoints, state management, `package.json`, `manifest.json` | Deep review |
| **Medium** | UI components, platform-specific code, background services | Standard review |
| **Low** | Comments, type-only, formatting, tests, docs | Scan for anomalies |

## Scoring System

Rate the PR on 4 dimensions (1-10 each):

| Dimension | Weight | What to evaluate |
|-----------|--------|-----------------|
| **🔒 安全性** | 35% | Secret leakage, auth bypass, supply-chain risk, input validation |
| **💎 代码质量** | 30% | Hooks safety, error handling, race conditions, null safety, DRY, reuse of existing implementations |
| **🏛️ 架构合理性** | 20% | Import hierarchy, separation of concerns, cross-platform consistency |
| **✅ 完整性** | 15% | Edge cases handled, test coverage, migration paths, docs |

**Total Score** = weighted average, rounded to 1 decimal.

| Score | Verdict | Action |
|-------|---------|--------|
| **8.0 - 10.0** | ✅ 可直接合入 | No blockers, minor suggestions only |
| **5.0 - 7.9** | ⚠️ 需修改后复审 | Has issues that should be fixed before merge |
| **< 5.0** | ❌ 建议打回重做 | Fundamental issues in security or architecture |

**Scoring anchors** — to keep scores consistent:
- Start at 8 for each dimension, deduct for issues found
- A single P0 security issue → Security capped at 3
- A single P0 crash/runtime bug → Code Quality capped at 5
- Import hierarchy violation → Architecture capped at 4

## Confidence Levels

Use one confidence per finding. The score gate also accepts `high`, `medium` and `low`.

| Tag | Meaning | When to use |
|-----|---------|-------------|
| **🔵 High** | Confirmed, verifiable from code | Clear bug, obvious violation, reproducible |
| **🟠 Medium** | Likely issue, needs context | Pattern suggests problem, might be intentional |
| **⚪ Low** | Possible issue, needs human check | Heuristic match, depends on business logic |

Agreement between reviewers records multiple sources; it does not establish
**🔵 High** confidence. High confidence requires a concrete execution path in
the reviewed code snapshot, a regression test, or reproduction evidence that confirms
the issue. State missing conditions when evidence is incomplete.

## Auto-Fix Patches

Offer a small diff when the fix is unambiguous and verifiable against the
reviewed code. Keep suggestions separate from edits.

Do NOT generate auto-fix for:
- Logic changes requiring business context understanding
- Security fixes needing architectural decisions
- Performance optimizations with tradeoffs
- **Clustered / state-inflating patches**: when a single file already has `>= 2` P0/P1 findings or fixing the finding would add another `useState`/`useRef`/boolean guard on top of an already complex flow, do NOT generate an additive local `Auto-fix` patch; instead recommend a convergent state-machine or boundary refactor that reduces net complexity.

## GH CLI Inline Comments

The existing automatic-comment workflow applies when user authorization covers
posting to the specified PR, including an applicable standing authorization.
Post qualifying findings in the same turn without reconfirming that permission.
If the current request prohibits posting or no publishing authorization applies,
return the findings locally. Reviewing a local diff alone does not identify an
authorized remote target. Publishing never authorizes source edits.

**Comment threshold**: P0 (any confidence) OR P1 with 🔵 High confidence. This means:
- All P0 findings (regardless of confidence)
- All P1 findings with 🔵 High confidence supported by current-head evidence
- Excludes: P2 findings, and P1 with 🟠 Medium or ⚪ Low confidence

For a P0 with incomplete evidence, explicitly state its confidence and the
conditions that still require verification in the posted comment.

Use the validated `publishPayload` for the specified repository and PR.
Attach suggestions only to the relevant changed lines. If the head moved,
revalidate the finding and anchor before publishing.

Publish only qualifying entries in `publishPayload.comments`. If none qualify, post nothing.
Keep unanchored findings in the summary unless the gate supplies a valid
alternative anchor or routes to an existing thread. Avoid duplicate comments.

## Unified Report Format

Report in Chinese. Lead with verified findings in priority order, or state
that none were found. Identify the comparison, PR type, validation performed
and outstanding risks. Give each finding a priority, confidence, file and line,
trigger, impact, evidence and suggested fix. Distinguish new regressions from
pre-existing behavior. Include relevant tests and any material disagreements.

Include the four dimension scores, total and verdict without repeating each
finding in a second table. Preserve the score gate's structured inputs,
`publishPayload` and generated appendix. If publishing is in scope, report
each actual outcome with its link or failure reason. Claim publication only
after tool confirmation. Omit empty sections and PR-only fields for local diffs.

## Priority Definitions

Use one priority per finding.

| Priority | Criteria | Action |
|----------|----------|--------|
| **P0** | Security vulnerability, key/fund exposure, data loss, crash, runtime bug affecting users, build failure | Blocker — must fix before merge |
| **P1** | Edge-case bug, concurrency risk, robustness gap, maintainability problem | Should fix before merge |
| **P2** | Nice-to-have, minor inconsistency, nit (naming, comments, style) | Follow-up / optional |

Historical PR threads may still use the legacy 5-tier scale; when analyzing them, map old P1 → P0, old P2 → P1, old P3/P4 → P2.

Use `yarn check:bloat` to assess clustered findings and recommend a shared
boundary fix. Report each verified defect at its actual priority.

## Reference Files

- [references/security-and-supply-chain.md](references/security-and-supply-chain.md) — PII leakage, AuthN/AuthZ, supply-chain, manifest permissions
- [references/code-quality-patterns.md](references/code-quality-patterns.md) — Hooks, race conditions, null safety, concurrent requests, error handling
- [references/onekey-platform-patterns.md](references/onekey-platform-patterns.md) — Android/iOS crashes, Fabric, BigNumber, build/CI
- [references/quick-commands.md](references/quick-commands.md) — Bash one-liners for automated checking
- [references/score-gate.md](references/score-gate.md) — Quantitative review score gate CLI, JSON schemas, and rollout modes
