# List Pending Review PRs

Find all open PRs from team members that have requested changes, need Code Owner review, or need additional approvals.

## No Arguments Required

This command runs with predefined team member list and Code Owners.

## Configuration

**Team Members** (PR Authors):
huhuanming, originalix, limichange, sidmorizon, ezailWang, weatherstar, ByteZhang1024, franco-chan, Kahnchan, yikZero, Minnzen, Charon-Fan, wabicai, littlesmilelove

**Code Owners** (from `.github/CODEOWNERS`):

- `@OneKeyHQ/big-fe` owns every path by default.
- `@OneKeyHQ/big-fe-reviewer` (App owners) owns the high-risk paths. List its members with `gh api orgs/OneKeyHQ/teams/big-fe-reviewer/members --jq '.[].login'`.

## Workflow Steps

1. **Fetch open PRs for all team members**
   - For each team member:
     - Run `gh pr list --author <author> --state open --json number,title,url,isDraft,author,createdAt,reviews,labels --limit 100`
   - Combine all results
   - Exclude draft PRs (`isDraft: true`)
   - Exclude PRs with label `request codereview`

2. **Check CI and merge status for each PR**
   - Run `gh pr view <number> --json mergeable,mergeStateStatus,statusCheckRollup`
   - Detect conflicts (`mergeable: "CONFLICTING"`)
   - Detect CI failures (any check with `conclusion: "FAILURE"`)

3. **Analyze review status for each PR**
   - Run:
     ```bash
     gh api graphql -F n=<number> -f query='query($n:Int!){repository(owner:"OneKeyHQ",name:"app-monorepo"){pullRequest(number:$n){reviewDecision reviewRequests(first:20){nodes{asCodeOwner requestedReviewer{... on Team{slug}}}} latestOpinionatedReviews(first:20,writersOnly:true){nodes{state author{login}}}}}}'
     ```
   - `reviewDecision` comes from the branch rules, so it already counts the required approvals, the Code Owner rule, and blocking change requests. Skip PRs where it is `APPROVED`.
   - Approvers are the `latestOpinionatedReviews` with `state: APPROVED`.
   - Blocking reviewers are the `latestOpinionatedReviews` with `state: CHANGES_REQUESTED`.
   - The PR needs an App owner when `reviewRequests` has an entry with `asCodeOwner: true` for the team `big-fe-reviewer`. GitHub adds it when the PR changes a high-risk path.

4. **Categorize PRs into three groups**, putting each PR in the first group that matches:

   **Group 1: 有人要求修改**
   - PRs whose `reviewDecision` is `CHANGES_REQUESTED`
   - Another approval does not unblock them. The author addresses the comments, then the blocking reviewer approves or their review is dismissed

   **Group 2: 缺少 App owner 审查**
   - PRs that need an App owner (see step 3)
   - These need App owner attention

   **Group 3: 需要 Approve**
   - All other PRs that are not `APPROVED`
   - These need an approval from a `@OneKeyHQ/big-fe` member

5. **Generate report**
   - Output directly to Claude Code console (do NOT save to file)
   - Use Slack-friendly format with clickable links
   - Title in Chinese, NO emoji (emoji displays too large in Slack)
   - Add blank line between sections
   - Format: `• [#number title](url) - author (approvers) status`
   - In group 1, also list the blocking reviewers as `(✗ username)`
   - Add status indicators only for issues:
     - `❌ 冲突` - has merge conflicts
     - `💥 CI失败` - CI checks failed
   - Sort by created date (oldest first - highest priority)

## Example Usage

```bash
/pending-reviews
```

## Example Output

```
**待 Review PR - 2025-01-13**

**有人要求修改 (1)**
• [#9640 fix(referral): handle empty invite code](url) - limichange (✗ originalix)

**缺少 App owner 审查 (3)**
• [#9638 feat(components): add description prop to Popover](url) - limichange
• [#9637 fix(referral): restore filter and export buttons](url) - limichange (✓ yikZero)
• [#9636 fix(referral): remove alert](url) - limichange ❌ 冲突

**需要 Approve (2)**
• [#9646 fix(referral): use correct icon](url) - limichange
• [#9648 fix: only bold current status](url) - limichange 💥 CI失败
```

## Filtering Rules

- Only non-draft, open PRs are included
- PRs with label `request codereview` are excluded
- PRs whose `reviewDecision` is `APPROVED` are excluded (ready to merge, no action needed)
- Sorted by creation date to prioritize older PRs

## Status Indicators

- `(✓ username)` - approved by this user, but the PR still cannot merge
- `(✗ username)` - this user requested changes; the PR stays blocked until they approve or their review is dismissed
- `❌ 冲突` - has merge conflicts, author needs to resolve
- `💥 CI失败` - CI checks failed, author needs to fix
- No indicator = CI passing, no conflicts
