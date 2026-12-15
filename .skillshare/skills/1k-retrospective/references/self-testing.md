# Self-testing

Apply the checks relevant to the change. Keep section numbers stable for case studies.

## 1. Code Quality

- [ ] Preserve required behavior when moving logic. Combine offset calculations only when they cancel the same quantity. Tab height and safe-area insets can differ.

## 2. React Check

- [ ] Check hook dependencies, stale closures and unstable fallback objects or arrays passed to memoized consumers.

## 3. Cross-Platform Impact

- [ ] Identify affected platforms. For shared UI, verify narrow and wide layouts. For inset changes, check notched iOS with the keyboard shown and hidden.

## 4. Business Logic & Regression

- [ ] Implementation matches original requirement
- [ ] Edge cases covered: empty data, null, loading, error states
- [ ] Data flow end-to-end: API → state → UI
- [ ] Shared hook/utility modified → checked all consumers
- [ ] Type definitions changed → all consumers updated
- [ ] State atoms modified → verified all readers/writers
- [ ] Every file touched maps to the stated task / PR title — incidental refactors outside scope are split out or explicitly called out for review (a focused title makes reviewers skip unrelated diffs)
- [ ] Logic moved between files carries its surrounding guard/condition and scope (e.g. a `showFooter` / `isNative` gate, or a captured inset), not just the function body

## 5. Potential Bugs (skip for docs/config-only changes)

- [ ] No race conditions in async operations
- [ ] No stale closures capturing outdated state
- [ ] No memory leaks: subscriptions/listeners cleaned up
- [ ] No infinite loops from useEffect dependency chains
- [ ] "Not loaded" (`null`/`undefined`) vs "empty" (`[]`) properly distinguished

## 6. Unit Tests

- [ ] For logic changes, add or update tests for the happy path and applicable empty, null and error cases. For fixes, reproduce the original bug.
- [ ] Run `yarn jest --runTestsByPath <test-file>` and require a passing result. The commit and PR profiles do not run these tests.

## 7. Lint & Type Check

- [ ] Before reporting non-trivial code changes complete, require passing applicable lint and TypeScript checks. Check the actual delivery, including unstaged and new files and their affected TypeScript projects. A staged-only check covers only changes that match its checked snapshot.
- [ ] When auto-fixes are prohibited, use equivalent read-only lint and type checks for the same delivery. If a runner owns the checks, use its results for the same snapshot. Report any unavailable check and its verification gap.
- [ ] Follow the [repository gates](../../../../CLAUDE.md#git-and-checks) for commits and PR readiness.

## 8. Manual Verification

- [ ] Verify the affected interaction on the running target. Check the resulting state, screen content and logs, including relevant loading, empty and failure states.

## 9. Summary Output

Report the outcome, verification evidence and any meaningful gaps.

## Selective Bug Fix Case Recording

Ordinary bug fixes do **not** require a case study. Record a case only when it adds a non-obvious, reusable lesson that helps diagnose or prevent similar failures beyond this specific fix.

- Record cases with a verified root cause and a concrete, reusable diagnostic method or prevention check, such as a subtle platform constraint, a difficult cross-runtime interaction, or a recurring failure that exposes a gap in existing checks.
- Skip routine spacing, styling, copy, and straightforward logic fixes unless they meet the same reuse criteria. Severity or the fact that a bug was fixed is not sufficient on its own.
- Skip cases that merely repeat an existing lesson without adding useful diagnostic or prevention detail.
- Reviewers must not flag a missing case study for ordinary fixes or request a skip explanation. When requesting a case study, identify the specific reusable lesson worth preserving.

For qualifying cases, append to [case-studies.md](case-studies.md) (`.skillshare/skills/1k-retrospective/references/case-studies.md`):

```markdown
## Case: [Title]
**Date**: YYYY-MM-DD | **Platforms**: [affected]
**Symptom**: [what the user saw]
**Root Cause**: [what was actually wrong]
**Fix**: [what was changed]
**Catchable by**: [Section N: check item, or "NEW — not covered"]
```

Record cases in the case file. Use `1k-retrospective` for checklist updates.
