#!/usr/bin/env node
/**
 * Check that a pull request's base chain ends at main.
 * A non-main base is valid only while an open parent PR links that base to main.
 * Read-only: uses GitHub's public PR metadata; never updates a branch or PR.
 */
import assert from 'node:assert/strict';

export function classifyPullRequestTarget({ baseRef, repository, pullRequests, currentNumber = null }) {
  if (typeof baseRef !== 'string' || !baseRef.trim()) {
    return { ok: false, kind: 'missing-base', message: 'This pull request has no readable base branch. Set its base to main or to an active parent PR branch.' };
  }
  if (baseRef === 'main') return { ok: true, kind: 'main', chain: [], summary: 'This pull request targets main.' };

  let ref = baseRef;
  const chain = [];
  const seen = new Set(currentNumber === null ? [] : [currentNumber]);
  for (let depth = 0; depth < 20; depth += 1) {
    const parent = pullRequests.find(pullRequest =>
      pullRequest.state === 'open'
      && pullRequest.number !== currentNumber
      && pullRequest.head?.ref === ref
      && pullRequest.head?.repo?.full_name === repository
      && typeof pullRequest.base?.ref === 'string');
    if (!parent) {
      return {
        ok: false,
        kind: 'missing-parent',
        message: `This pull request targets ${baseRef}, but no open parent pull request has head branch ${ref} in ${repository}. The stacked parent may already be merged or closed. Retarget this pull request to main (or to an active stack whose chain ends at main) before review or merge.`,
      };
    }
    if (seen.has(parent.number)) {
      return { ok: false, kind: 'cycle', message: `The pull-request base chain repeats #${parent.number}. Point the stack back to main and retarget the child PRs.` };
    }
    seen.add(parent.number);
    chain.push({ number: parent.number, head: parent.head.ref, base: parent.base.ref });
    ref = parent.base.ref;
    if (ref === 'main') {
      const route = chain.map(link => `#${link.number} (${link.head} → ${link.base})`).join(', then ');
      return {
        ok: true,
        kind: 'stack',
        chain,
        summary: `Active stack: merge the parent chain first — ${route}. After each parent merges, retarget its child PR to main; do not merge into a stale stacked base.`,
      };
    }
  }
  return { ok: false, kind: 'too-deep', message: 'The pull-request base chain is more than 20 PRs deep. Flatten or simplify the stack before merging.' };
}

export function findStaleStackedPullRequests({ repository, pullRequests }) {
  return pullRequests
    .filter(pullRequest => pullRequest.state === 'open' && pullRequest.base?.ref && pullRequest.base.ref !== 'main')
    .map(pullRequest => ({ pullRequest, result: classifyPullRequestTarget({ baseRef: pullRequest.base.ref, repository, pullRequests, currentNumber: pullRequest.number }) }))
    .filter(entry => !entry.result.ok);
}

function nextLink(linkHeader) {
  if (!linkHeader) return null;
  for (const part of linkHeader.split(',')) {
    const match = /<([^>]+)>\s*;\s*rel="next"/.exec(part);
    if (match) return match[1];
  }
  return null;
}

async function fetchOpenPullRequests(repository, token) {
  if (!/^[^/]+\/[^/]+$/.test(repository)) throw new Error('GITHUB_REPOSITORY must be owner/repo.');
  if (!token) throw new Error('GH_TOKEN or GITHUB_TOKEN is required for the open-PR lookup.');
  let url = `https://api.github.com/repos/${repository}/pulls?state=open&per_page=100`;
  const pulls = [];
  while (url) {
    const response = await fetch(url, {
      headers: {
        Accept: 'application/vnd.github+json',
        Authorization: `Bearer ${token}`,
        'X-GitHub-Api-Version': '2022-11-28',
        'User-Agent': 'marp-live-pr-base-guard',
      },
    });
    if (!response.ok) throw new Error(`GitHub pull-request lookup returned HTTP ${response.status}.`);
    const page = await response.json();
    if (!Array.isArray(page)) throw new Error('GitHub pull-request lookup did not return an array.');
    pulls.push(...page);
    if (pulls.length > 1000) throw new Error('More than 1000 open pull requests; simplify the stack or check the base manually.');
    url = nextLink(response.headers.get('link'));
  }
  return pulls;
}

async function postStaleStackFailures(repository, token) {
  const pullRequests = await fetchOpenPullRequests(repository, token);
  const stale = findStaleStackedPullRequests({ repository, pullRequests });
  if (stale.length === 0) {
    console.log('No open pull requests have a stale stacked base.');
    return;
  }
  for (const { pullRequest, result } of stale) {
    const response = await fetch(`https://api.github.com/repos/${repository}/check-runs`, {
      method: 'POST',
      headers: {
        Accept: 'application/vnd.github+json',
        Authorization: `Bearer ${token}`,
        'X-GitHub-Api-Version': '2022-11-28',
        'User-Agent': 'marp-live-pr-base-guard',
      },
      body: JSON.stringify({
        name: 'branch-target',
        head_sha: pullRequest.head.sha,
        status: 'completed',
        conclusion: 'failure',
        output: {
          title: 'Stacked parent merged — retarget this PR to main',
          summary: `${result.message}\n\nThis refresh was triggered by a push to main. The earlier success was a snapshot from when the parent was still open.`,
        },
      }),
    });
    if (!response.ok) throw new Error(`Could not post stale-base check for #${pullRequest.number}: HTTP ${response.status}.`);
    console.log(`::warning title=Stale stacked base::#${pullRequest.number} — parent chain no longer reaches main; posted branch-target failure. Retarget the PR to main.`);
  }
}

export function assertSelfTest() {
  const repository = 'owner/repo';
  const pull = (number, head, base, state = 'open') => ({ number, state, head: { ref: head, sha: `sha-${number}`, repo: { full_name: repository } }, base: { ref: base } });
  const direct = classifyPullRequestTarget({ baseRef: 'main', repository, pullRequests: [] });
  assert.equal(direct.ok, true);
  assert.equal(direct.kind, 'main');

  const stack = classifyPullRequestTarget({
    baseRef: 'feature/a', repository, currentNumber: 100053,
    pullRequests: [pull(100053, 'feature/b', 'feature/a'), pull(100001, 'feature/a', 'main')],
  });
  assert.equal(stack.ok, true);
  assert.equal(stack.kind, 'stack');
  assert.deepEqual(stack.chain.map(item => item.number), [100001]);
  assert.match(stack.summary, /merge the parent chain first/i);

  const chained = classifyPullRequestTarget({
    baseRef: 'feature/b', repository, currentNumber: 30,
    pullRequests: [pull(20, 'feature/b', 'feature/a'), pull(10, 'feature/a', 'main')],
  });
  assert.equal(chained.ok, true);
  assert.deepEqual(chained.chain.map(item => item.number), [20, 10]);

  const missing = classifyPullRequestTarget({
    baseRef: 'feature/a', repository,
    pullRequests: [pull(20, 'feature/b', 'feature/a')],
  });
  assert.equal(missing.ok, false);
  assert.equal(missing.kind, 'missing-parent');
  assert.match(missing.message, /retarget this pull request to main/i);

  const merged = classifyPullRequestTarget({
    baseRef: 'feature/a', repository,
    pullRequests: [pull(10, 'feature/a', 'main', 'closed')],
  });
  assert.equal(merged.ok, false, 'closed/merged parent PRs are not active stack links');

  const cycle = classifyPullRequestTarget({
    baseRef: 'feature/a', repository, currentNumber: 99,
    pullRequests: [pull(2, 'feature/a', 'feature/b'), pull(3, 'feature/b', 'feature/a')],
  });
  assert.equal(cycle.ok, false);
  assert.equal(cycle.kind, 'cycle');

  const wrongRepo = classifyPullRequestTarget({
    baseRef: 'feature/a', repository,
    pullRequests: [{ ...pull(10, 'feature/a', 'main'), head: { ref: 'feature/a', repo: { full_name: 'someone/fork' } } }],
  });
  assert.equal(wrongRepo.ok, false, 'a same-named branch in another repository is not a parent');

  const activeStack = [pull(2, 'feature/b', 'feature/a'), pull(1, 'feature/a', 'main')];
  assert.deepEqual(findStaleStackedPullRequests({ repository, pullRequests: activeStack }), [], 'an active stack is not stale');
  const staleStack = findStaleStackedPullRequests({ repository, pullRequests: [pull(2, 'feature/b', 'feature/a')] });
  assert.deepEqual(staleStack.map(entry => entry.pullRequest.number), [2], 'when the parent disappears, the child is marked stale');
  assert.equal(staleStack[0].result.kind, 'missing-parent');
  assert.equal(findStaleStackedPullRequests({ repository, pullRequests: [pull(3, 'feature/c', 'main')] }).length, 0, 'a direct-to-main PR is never stale');
}

if (import.meta.url === `file://${process.argv[1]}`) {
  if (process.argv.includes('--self-test')) {
    assertSelfTest();
    console.log('PR base guard self-test passed: main, active stack, chained stack, stale-after-parent-merge, missing/merged parent, cycle and foreign-repo cases.');
  } else {
    const repository = process.env.GITHUB_REPOSITORY || '';
    const token = process.env.GH_TOKEN || process.env.GITHUB_TOKEN || '';
    if (process.argv.includes('--fail-stale')) {
      await postStaleStackFailures(repository, token);
    } else {
      const baseRef = process.env.PR_BASE_REF || '';
      const pulls = await fetchOpenPullRequests(repository, token);
      const result = classifyPullRequestTarget({
        baseRef, repository, pullRequests: pulls,
        currentNumber: Number.isInteger(Number(process.env.PR_NUMBER)) && Number(process.env.PR_NUMBER) > 0 ? Number(process.env.PR_NUMBER) : null,
      });
      if (result.ok) console.log(`::notice title=PR base target OK::${result.summary}`);
      else { console.error(`::error title=PR base target::${result.message}`); process.exitCode = 1; }
    }
  }
}
