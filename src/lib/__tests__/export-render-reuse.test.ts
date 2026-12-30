import { describe, expect, it, vi } from 'vitest';

const { renderDeckSpy } = vi.hoisted(() => ({ renderDeckSpy: vi.fn() }));
vi.mock('../marp', async importOriginal => {
  const actual = await importOriginal<typeof import('../marp')>();
  renderDeckSpy.mockImplementation((...args: Parameters<typeof actual.renderDeck>) => actual.renderDeck(...args));
  return { ...actual, renderDeck: renderDeckSpy };
});

import { buildExportBundle } from '../export-bundle';

const source = '# Reuse check\n\n<!-- notes: PRIVATE_REUSE_NOTE -->\n\n---\n\n## Second\n';

describe('bundle render reuse', () => {
  it('uses only the original deck render and one public render for public and speaker handouts', async () => {
    renderDeckSpy.mockClear();
    const result = await buildExportBundle(source, { notes: true, resources: false, script: false, layout: 'one-up' });
    expect(renderDeckSpy).toHaveBeenCalledTimes(2);
    expect(result.manifest.artifacts.map(artifact => artifact.path)).toContain('speaker/handout.html');
    const publicHandout = result.manifest.artifacts.find(artifact => artifact.path === 'handout.html');
    const speakerHandout = result.manifest.artifacts.find(artifact => artifact.path === 'speaker/handout.html');
    expect(publicHandout).toBeDefined();
    expect(speakerHandout).toBeDefined();
  });
});
