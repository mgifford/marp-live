import { describe, expect, it, vi } from 'vitest';
import { renderMarp } from '../marp';

const { initialize, render } = vi.hoisted(() => ({
  initialize: vi.fn(),
  render: vi.fn(async () => ({
    svg: '<svg xmlns="http://www.w3.org/2000/svg"><title>Flow</title><desc>Start to finish</desc></svg>',
  })),
}));

vi.mock('mermaid', () => ({ default: { initialize, render } }));

describe('Mermaid enhancements', () => {
  it('renders actual diagram fences as accessible inert images', async () => {
    const html = await renderMarp('# Diagram\n\n```mermaid\ngraph LR\nA-->B\n```');
    const doc = new DOMParser().parseFromString(html, 'text/html');
    const image = doc.querySelector('img.mermaid-diagram');
    expect(initialize).toHaveBeenCalledWith(expect.objectContaining({ securityLevel: 'strict' }));
    expect(render).toHaveBeenCalledTimes(1);
    expect(image?.getAttribute('alt')).toBe('Flow. Start to finish');
    expect(image?.getAttribute('src')).toMatch(/^data:image\/svg\+xml;charset=utf-8,/);
    expect(doc.querySelector('section svg')).toBeNull();
  });

  it('leaves invalid diagrams as source code', async () => {
    render.mockRejectedValueOnce(new Error('Invalid diagram'));
    const warning = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const html = await renderMarp('# Diagram\n\n```mermaid\ninvalid\n```');
    const doc = new DOMParser().parseFromString(html, 'text/html');
    expect(doc.querySelector('code.language-mermaid')?.textContent).toContain('invalid');
    expect(doc.querySelector('img.mermaid-diagram')).toBeNull();
    expect(warning).toHaveBeenCalled();
    warning.mockRestore();
  });

  it('does not interpret Mermaid text inside ordinary code fences', async () => {
    const count = render.mock.calls.length;
    await renderMarp('# Code\n\n````text\n```mermaid\ngraph LR\nA-->B\n```\n````');
    expect(render).toHaveBeenCalledTimes(count);
  });
});
