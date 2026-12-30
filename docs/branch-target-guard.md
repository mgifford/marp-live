# PR branch-target guard and landing evidence (#53)

Green feature CI does **not** prove that code reached `main`. Four rounds of merged PRs stayed outside main when their base was a stacked feature branch: #20→#21, #40→#41, #47/#48→#49 and #56→#57. This guard makes the topology visible before a merge.

## What runs

`.github/workflows/pr-branch-target.yml` runs on pull-request opened/edited/reopened/synchronized/ready_for_review events, with only `contents: read` and `pull-requests: read`. It also runs on pushes to `main` (and manual dispatch) for the stale-check refresh job below.

1. It runs `node scripts/pr-base-guard.mjs --self-test`; the self-test covers direct-to-main, one active parent, a chained active stack, a missing/merged parent, a cycle and a same-named branch in a foreign repository.
2. It reads open pull-request metadata through the GitHub API and follows `head.ref` → `base.ref` from this PR's base.
   - Base `main` → **pass**.
   - Base branch with an **open parent PR** whose chain reaches `main` → **pass** with a notice listing the chain. A valid intentional stack is not blocked.
   - Base branch with no open parent PR (likely its PR was merged/closed) → **fail**: retarget this PR to `main` (or an active stack), do not merge it into the stale branch.
   - Repeated PRs in the chain → **fail** with a cycle message.
3. No branch, label, base or PR is changed by the PR event job. The workflow uses no new dependency.

### Stale-success mitigation after a parent merges

A check result is a snapshot for a commit. Merging a parent PR does **not** normally trigger a new `pull_request` event on its child, so a child that passed while its parent was open could keep that successful `branch-target` result after the parent disappears from the open-PR chain. That is a real GitHub Actions/check-status limitation, not something the PR-event job alone can prevent.

The workflow now also has a `retire-stale-stacks` job on **push to main** and **manual dispatch**. It reads all open PR metadata, applies the same chain rule to every open PR, and for an open PR whose non-main base has no open parent chain to main it posts a fresh failing **`branch-target`** check run on that PR head SHA, with the retarget message. This updates the latest result for that check context; it does not retarget or merge the PR. The job never checks out or executes PR code and has only `contents: read`, `pull-requests: read`, and `checks: write`. The normal PR-event job remains read-only. It does not run automatically for forks or create branches.

If a child is later retargeted to main, the PR edit triggers the normal read-only check and a new passing result. The refresh also runs on manual dispatch if a parent was closed without a main push.

Run the deterministic dry-run locally:

```bash
node scripts/pr-base-guard.mjs --self-test
```

The live check needs PR metadata. With an authenticated GitHub CLI (read-only API read, no writes):

```bash
pr_base_ref=feature/example PR_NUMBER=123 GITHUB_REPOSITORY=mgifford/marp-live GH_TOKEN="$(gh auth token)" node scripts/pr-base-guard.mjs
```

The self-test is reproduced in CI on every PR. A real stale-base run is also possible by using the old branch name, but it is informational; use an active open parent for a passing stack example.

## Valid stack and retarget sequence

1. Open the **parent** PR to `main` first. Its base is `main`.
2. Open the child with base = the parent's **head branch**. The guard accepts this only while the parent PR remains open and the chain reaches main.
3. Review/merge the parent to `main`.
4. **Retarget the child PR to `main` before merging it.** For a deeper stack, repeat upward one parent at a time.
5. Merge the child to `main` only. Re-run/refresh the child's branch-target check after a retarget; changing the parent's base does not automatically re-run every child.
6. Verify the actual merge commit is on `main` and the production run uses that revision — branch CI or a green PR is not enough.

`AGENTS.md` and the PR template state the same contract. The issue links and phase acceptance comments must name the actual merged commit and, where applicable, the deployment run using `revision.json`/`pnpm verify:production`.

## Limitations and maintainer action

- Adding this workflow makes a check visible; it does **not** by itself enforce branch protection. A maintainer must make **PR branch target** required (and decide whether bypass for administrators is allowed) in branch protection/rulesets. This record does not claim that setting was changed. A required check must use the context name **`branch-target`** so the refresh failure is understood by branch protection; validate this with one disposable active stack before relying on it as a merge gate.
- GitHub's `edited` event covers a changed base branch, but child PR checks may still need a re-run after a parent PR's base is retargeted. The main-push refresh covers the parent-disappears case; re-run the check when in doubt. A main push may not occur for every possible closure path, so manual dispatch is provided.
- The lookup uses up to 1000 open PRs and follows at most 20 parent links. It ignores closed/merged parents and same-named branches from other repositories. More complex or fork-based stacks need manual review.
- The check cannot verify deployment by itself and cannot close or reopen issues. After merge a maintainer/agent must still inspect the main merge tree and production revision.
- If API lookup fails, the guard fails with an HTTP message rather than assuming success. The self-test still runs without GitHub credentials.

## Manual pre-merge checklist

- [ ] Base is `main`, or the active-stack chain notice names an open parent that ultimately reaches `main`.
- [ ] If this was stacked: after the parent merges, the PR base shows `main` (not the stale feature branch).
- [ ] PR branch target check is passing **on the target base after any retarget**.
- [ ] After merge: `git log --oneline origin/main` shows the merge/commit and the relevant deployment run's `revision.json` matches that commit.
- [ ] For a phase: link the actual main merge, deployment run and issue acceptance evidence; do not close from branch CI alone.
