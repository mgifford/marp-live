/** Bounded line-based diff shared by source-change previews. */
export interface LineDiffLine {
  kind: 'same' | 'added' | 'removed';
  text: string;
}

/** A bounded, line-based diff for source-change previews. */
export function diffLines(before: string, after: string): LineDiffLine[] {
  const a = before.replace(/\r\n/g, '\n').split('\n');
  const b = after.replace(/\r\n/g, '\n').split('\n');
  const n = a.length;
  const m = b.length;
  if (n * m > 2_500_000) {
    let prefix = 0;
    while (prefix < n && prefix < m && a[prefix] === b[prefix]) prefix += 1;
    let suffix = 0;
    while (suffix < n - prefix && suffix < m - prefix
      && a[n - 1 - suffix] === b[m - 1 - suffix]) suffix += 1;
    return [
      ...a.slice(0, prefix).map(text => ({ kind: 'same' as const, text })),
      ...a.slice(prefix, n - suffix).map(text => ({ kind: 'removed' as const, text })),
      ...b.slice(prefix, m - suffix).map(text => ({ kind: 'added' as const, text })),
      ...a.slice(n - suffix).map(text => ({ kind: 'same' as const, text })),
    ];
  }
  const table = Array.from({ length: n + 1 }, () => new Uint16Array(m + 1));
  for (let i = n - 1; i >= 0; i -= 1) {
    for (let j = m - 1; j >= 0; j -= 1) {
      table[i][j] = a[i] === b[j]
        ? table[i + 1][j + 1] + 1
        : Math.max(table[i + 1][j], table[i][j + 1]);
    }
  }
  const result: LineDiffLine[] = [];
  let i = 0;
  let j = 0;
  while (i < n && j < m) {
    if (a[i] === b[j]) {
      result.push({ kind: 'same', text: a[i] });
      i += 1;
      j += 1;
    } else if (table[i + 1][j] >= table[i][j + 1]) {
      result.push({ kind: 'removed', text: a[i] });
      i += 1;
    } else {
      result.push({ kind: 'added', text: b[j] });
      j += 1;
    }
  }
  while (i < n) {
    result.push({ kind: 'removed', text: a[i] });
    i += 1;
  }
  while (j < m) {
    result.push({ kind: 'added', text: b[j] });
    j += 1;
  }
  return result;
}
