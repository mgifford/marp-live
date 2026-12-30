import { describe, expect, it } from 'vitest';
import mainSource from '../../main.ts?raw';
import audienceSource from '../../audience.ts?raw';
import presenterSource from '../../presenter.ts?raw';
import audienceHtml from '../../../audience/index.html?raw';
import presenterHtml from '../../../presenter/index.html?raw';
import editorHtml from '../../../index.html?raw';

describe('route-specific application entries', () => {
  it('imports only the mounted app from each entry and uses that entry from its HTML', () => {
    expect(mainSource).toContain("from './App.svelte'");
    expect(mainSource).not.toContain('AudienceApp');
    expect(mainSource).not.toContain('PresenterApp');
    expect(audienceSource).toContain("from './AudienceApp.svelte'");
    expect(audienceSource).not.toContain('PresenterApp');
    expect(presenterSource).toContain("from './PresenterApp.svelte'");
    expect(presenterSource).not.toContain('AudienceApp');
    expect(editorHtml).toContain('src="/src/main.ts"');
    expect(audienceHtml).toContain('src="/src/audience.ts"');
    expect(presenterHtml).toContain('src="/src/presenter.ts"');
  });
});
