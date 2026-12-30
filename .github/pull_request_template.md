## Target and landing check

<!-- This guard is advisory until a maintainer makes the branch-target check required. -->

- [ ] This PR targets `main`, **or** it is an intentional stack whose base has an open parent PR that leads back to `main`.
- [ ] If stacked: parent PR #____ is open and this PR's base is its head branch. I understand to **retarget this PR to `main` after the parent merges**; I will not merge it into a stale stacked base.
- [ ] I will use the **PR branch target** check result (not just green feature CI) before merging.
- [ ] For a phase delivery: I verified the actual `main` merge tree, deployment run and production revision before marking the phase delivered. Link the PR/commit/deployment evidence.

Why: #20→#21, #40→#41, #47/#48→#49 and #56→#57 all left code outside main because a stacked PR was merged into its old base. See [branch-target-guard.md](../docs/branch-target-guard.md).
