import { describe, expect, it } from 'vitest';
import { parse } from 'yaml';
import guide from '../../../docs/github-pages-handoff.md?raw';
import template from '../../../docs/examples/github-pages.yml?raw';

interface Workflow {
  on?: Record<string, unknown>;
  permissions?: Record<string, string>;
  concurrency?: { group?: string; 'cancel-in-progress'?: boolean };
  jobs?: Record<string, {
    needs?: string;
    permissions?: Record<string, string>;
    environment?: { name?: string; url?: string };
    steps?: { uses?: string; with?: Record<string, unknown>; run?: string }[];
  }>;
}

describe('GitHub Pages handoff template', () => {
  it('is valid YAML that deploys only main/dispatched runs with least privilege', () => {
    const workflow = parse(template) as Workflow;
    expect(workflow.on).toHaveProperty('push');
    expect(workflow.on).toHaveProperty('workflow_dispatch');
    expect(workflow.on).not.toHaveProperty('pull_request');
    expect(workflow.on).not.toHaveProperty('pull_request_target');
    expect(workflow.permissions).toEqual({ contents: 'read' });
    expect(workflow.concurrency).toEqual({ group: 'pages', 'cancel-in-progress': false });

    const build = workflow.jobs?.build;
    const deploy = workflow.jobs?.deploy;
    expect(build?.permissions).toEqual({ contents: 'read', pages: 'read' });
    expect(deploy?.permissions).toEqual({ pages: 'write', 'id-token': 'write' });
    expect(deploy?.needs).toBe('build');
    expect(deploy?.environment?.name).toBe('github-pages');
    expect(deploy?.environment?.url).toContain('page_url');
    const uses = (build?.steps ?? []).concat(deploy?.steps ?? [])
      .map(step => step.uses)
      .filter((value): value is string => Boolean(value));
    expect(uses).toEqual([
      'actions/checkout@3d3c42e5aac5ba805825da76410c181273ba90b1',
      'actions/configure-pages@45bfe0192ca1faeb007ade9deae92b16b8254a0d',
      'actions/upload-pages-artifact@fc324d3547104276b827a68afc52ff2a11cc49c9',
      'actions/deploy-pages@368f82528645a54fb793d4d04e342629a3f51346',
    ]);
  });

  it('pins actions and uploads only a validated public directory without running a build', () => {
    const pinned = [...template.matchAll(/uses:\s*([^\s#]+)/g)].map(match => match[1]);
    expect(pinned.length).toBeGreaterThan(0);
    for (const action of pinned) {
      expect(action).toMatch(/^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+@[0-9a-f]{40}$/);
    }
    expect(template).toContain('persist-credentials: false');
    expect(template).toContain('path: ./public');
    expect(template).toContain('test -f public/index.html');
    expect(template).toContain('marp-live-project');
    expect(template).toContain('.marprc.yml');
    expect(template).toContain('.vscode/settings.json');
    expect(template).toContain('public/speaker');
    expect(template).not.toContain('secrets.');
    expect(template).not.toMatch(/\$\{\{[^}]*github\.event/);
    expect(template).not.toMatch(/marp-cli|pnpm |npm install/);
  });

  it('documents the public-only boundary, subpath behavior and the CLI privacy warning', () => {
    expect(guide).toContain('examples/github-pages.yml');
    expect(guide).toContain('does **not** create repositories');
    expect(guide).toContain('public audience projection');
    expect(guide).toContain('presenter notes');
    expect(guide).toContain('https://<owner>.github.io/<repository>/');
    expect(guide).toContain('Not executed');
  });
});
