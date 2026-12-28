import { expect, test, type Page } from '@playwright/test';

async function waitForDeck(page: Page): Promise<void> {
  await expect(page.locator('#slide-position')).toHaveText(/^Slide \d+ of \d+$/, { timeout: 30000 });
  await expect(page.locator('#save-status')).not.toHaveAttribute('data-save-state', 'loading', { timeout: 10000 });
}

async function editor(page: Page) {
  return page.getByRole('textbox', { name: 'Markdown source' });
}

async function fillMarkdown(page: Page, markdown: string): Promise<void> {
  await (await editor(page)).fill(markdown);
}

async function waitForSaved(page: Page): Promise<void> {
  await expect(page.locator('#save-status')).toHaveText('Saved on this device', { timeout: 10000 });
}

async function openApp(page: Page): Promise<void> {
  await page.route('https://**/*', route => route.abort());
  await page.goto('./');
  await waitForDeck(page);
}

test('Save now persists dirty text immediately without waiting for the debounce', async ({ page }) => {
  await page.clock.install();
  await openApp(page);
  await page.clock.pauseAt(await page.evaluate(() => Date.now() + 1000));

  const source = '# Explicit save\n\nThis text must survive without the debounce timer.';
  await fillMarkdown(page, source);
  await expect(page.locator('#save-status')).toHaveAttribute('data-save-state', 'dirty');
  await expect(page.locator('#save-status')).toHaveText('Unsaved changes — saving soon');
  const saveNow = page.getByRole('button', { name: 'Save now', exact: true });
  await expect(saveNow).toBeEnabled();
  await saveNow.click();
  await expect(page.locator('#save-status')).toHaveAttribute('data-save-state', 'saved', { timeout: 5000 });
  await expect(saveNow).toBeDisabled();

  await page.clock.resume();
  await page.reload();
  await waitForDeck(page);
  await expect(await editor(page)).toHaveValue(source);
  await expect(page.locator('#save-status')).toHaveText('Draft restored from this device');
});

test('a synchronous unload journal recovers text after an immediate reload', async ({ page }) => {
  const dialogs: string[] = [];
  page.on('dialog', async dialog => {
    dialogs.push(dialog.type());
    await dialog.accept();
  });
  await openApp(page);

  const source = '# Interrupted save\n\nThe page reloaded before the 600 ms autosave fired.';
  await fillMarkdown(page, source);
  await expect(page.locator('#save-status')).toHaveAttribute('data-save-state', 'dirty');
  await expect(page.getByRole('button', { name: 'Save now', exact: true })).toBeEnabled();

  const beforeUnloadPrevented = await page.evaluate(() => {
    const event = new Event('beforeunload', { cancelable: true });
    window.dispatchEvent(event);
    return event.defaultPrevented;
  });
  expect(beforeUnloadPrevented).toBe(true);

  await page.reload({ waitUntil: 'domcontentloaded' });
  await expect(page.locator('.draft-banner--journal')).toContainText('Recovered unsaved text from this tab', { timeout: 5000 });
  await expect(await editor(page)).toHaveValue(source);
  await waitForSaved(page);
  await expect(page.locator('.draft-banner--journal')).toBeHidden({ timeout: 5000 });
  expect(await page.evaluate(() => Object.keys(localStorage).filter(key => key.includes(':journal:')))).toEqual([]);
  expect(dialogs.every(type => type === 'beforeunload')).toBe(true);

  const savedBeforeUnloadPrevented = await page.evaluate(() => {
    const event = new Event('beforeunload', { cancelable: true });
    window.dispatchEvent(event);
    return event.defaultPrevented;
  });
  expect(savedBeforeUnloadPrevented).toBe(false);

  await page.reload();
  await waitForDeck(page);
  await expect(await editor(page)).toHaveValue(source);
  await expect(page.locator('#save-status')).toHaveText('Draft restored from this device');
});

test('delayed IndexedDB initialization gates editing and restores the saved draft', async ({ page }) => {
  await page.addInitScript(() => {
    Object.defineProperty(window, 'indexedDB', { configurable: true, value: undefined });
  });
  await openApp(page);
  await expect(page.locator('.app-shell')).toHaveAttribute('data-storage-backend', 'localstorage');
  const source = '# Stored in fallback\n\nThis draft must load after the delayed database attempt.';
  await fillMarkdown(page, source);
  await waitForSaved(page);

  await page.addInitScript(() => {
    // A request that never fires makes the app's 3-second open watch time out,
    // exercising the loading gate before falling back to localStorage.
    Object.defineProperty(window, 'indexedDB', {
      configurable: true,
      value: { open() { return {}; } },
    });
  });
  await page.reload({ waitUntil: 'domcontentloaded' });
  await expect(page.locator('#save-status')).toHaveText('Loading saved draft…', { timeout: 2000 });
  await expect(page.locator('.app-shell')).toHaveAttribute('aria-busy', 'true');
  const loadingEditor = await editor(page);
  await expect(loadingEditor).toBeDisabled();
  await expect(page.getByRole('button', { name: 'Save now', exact: true })).toBeDisabled();

  await page.locator('details.file-menu summary').click();
  for (const action of ['New deck…', 'Open Markdown or JSON…', 'Convert legacy deck…', 'Deck settings…', 'Export Markdown (.md)']) {
    await expect(page.getByRole('button', { name: action, exact: true })).toBeDisabled();
  }
  await page.keyboard.press('Escape');

  await waitForDeck(page);
  await expect(page.locator('.app-shell')).not.toHaveAttribute('aria-busy', 'true');
  await expect(loadingEditor).toBeEnabled();
  await expect(loadingEditor).toHaveValue(source);
  await expect(page.locator('#save-status')).toHaveText('Draft restored from this device');
});

test('a newer localStorage fallback draft supersedes an older IndexedDB draft', async ({ page, context }) => {
  await openApp(page);
  await expect(page.locator('.app-shell')).toHaveAttribute('data-storage-backend', 'indexeddb');
  const older = '# Older IndexedDB draft\n\nThis record should not win.';
  await fillMarkdown(page, older);
  await waitForSaved(page);

  await page.addInitScript(() => {
    Object.defineProperty(window, 'indexedDB', { configurable: true, value: undefined });
  });
  await page.reload();
  await waitForDeck(page);
  await expect(page.locator('.app-shell')).toHaveAttribute('data-storage-backend', 'localstorage');
  await expect(await editor(page)).not.toHaveValue(older);

  const newer = '# Newer fallback draft\n\nThis text was saved while IndexedDB was unavailable.';
  await fillMarkdown(page, newer);
  await waitForSaved(page);
  await page.close();

  const page2 = await context.newPage();
  await page2.route('https://**/*', route => route.abort());
  await page2.goto('./');
  await waitForDeck(page2);
  await expect(page2.locator('.app-shell')).toHaveAttribute('data-storage-backend', 'indexeddb');
  await expect(await editor(page2)).toHaveValue(newer);
  await expect(page2.locator('#save-status')).toHaveText('Draft restored from this device');
  expect(await page2.evaluate(() => Object.keys(localStorage).filter(key => key.endsWith(':draft')))).toEqual([]);

  await page2.reload();
  await waitForDeck(page2);
  await expect(await editor(page2)).toHaveValue(newer);
});

test('clearing local data in one tab pauses another tab instead of resurrecting the draft', async ({ context }) => {
  const page1 = await context.newPage();
  await openApp(page1);
  const original = '# Shared draft\n\nThis must not reappear after another tab clears local data.';
  await fillMarkdown(page1, original);
  await waitForSaved(page1);

  const page2 = await context.newPage();
  await openApp(page2);
  await expect(await editor(page2)).toHaveValue(original);

  await page1.locator('details.advanced:not(.file-menu) summary').click();
  await page1.getByRole('button', { name: 'Clear all local data…' }).click();
  const dialog = page1.getByRole('dialog', { name: 'Clear all local data?' });
  await dialog.getByRole('button', { name: 'Clear all local data', exact: true }).click();
  await waitForDeck(page1);
  await expect(page1.locator('#save-status')).toHaveText('Starter deck — edits save on this device', { timeout: 15000 });

  await expect(page2.locator('.draft-banner--conflict')).toContainText('cleared in another tab', { timeout: 10000 });
  await expect(page2.getByRole('button', { name: 'Load latest draft' })).toHaveCount(0);
  await expect(page2.getByRole('button', { name: "Keep this tab's copy" })).toBeVisible();
  await expect(page2.getByRole('button', { name: "Discard this tab's copy" })).toBeVisible();
  await expect(await editor(page2)).toHaveValue(original);

  await page2.waitForTimeout(800);
  expect(await page2.evaluate(() => Object.keys(localStorage).filter(key => key.endsWith(':draft')))).toEqual([]);
  await page2.reload();
  await waitForDeck(page2);
  await expect(await editor(page2)).not.toHaveValue(original);
  await expect(page2.locator('#save-status')).toHaveText('Starter deck — edits save on this device');
});

test('a new deck replacement in one tab does not overwrite an older tab', async ({ context }) => {
  const page1 = await context.newPage();
  await openApp(page1);
  const original = '# Shared draft\n\nA replacement must be deliberate in each tab.';
  await fillMarkdown(page1, original);
  await waitForSaved(page1);

  const page2 = await context.newPage();
  await openApp(page2);
  await expect(await editor(page2)).toHaveValue(original);

  await page1.locator('details.file-menu summary').click();
  await page1.getByRole('button', { name: 'New deck…', exact: true }).click();
  const dialog = page1.getByRole('dialog', { name: 'Create a new deck?' });
  await dialog.getByRole('button', { name: 'Create new deck' }).click();
  await waitForSaved(page1);

  await expect(page2.locator('.draft-banner--conflict')).toContainText('changed in another tab', { timeout: 10000 });
  await expect(await editor(page2)).toHaveValue(original);
  await page2.reload();
  await waitForDeck(page2);
  await expect(await editor(page2)).toHaveValue(/# New deck/);
});

test('storage events and focus rechecks detect another tab when BroadcastChannel is unavailable', async ({ context }) => {
  await context.addInitScript(() => {
    Object.defineProperty(window, 'BroadcastChannel', { configurable: true, value: undefined });
    Object.defineProperty(window, 'indexedDB', { configurable: true, value: undefined });
  });
  const page1 = await context.newPage();
  await openApp(page1);
  await expect(page1.locator('.app-shell')).toHaveAttribute('data-storage-backend', 'localstorage');
  const original = '# Storage event base\n\nSaved through localStorage on this device.';
  await fillMarkdown(page1, original);
  await waitForSaved(page1);

  const page2 = await context.newPage();
  await openApp(page2);
  await expect(await editor(page2)).toHaveValue(original);

  await fillMarkdown(page1, '# Storage event changed\n\nAnother tab must not silently overwrite this.');
  await waitForSaved(page1);
  await expect(page2.locator('.draft-banner--conflict')).toContainText('changed in another tab', { timeout: 5000 });
  await expect(await editor(page2)).toHaveValue(original);
});

test('focus rechecks the IndexedDB revision when BroadcastChannel is unavailable', async ({ context }) => {
  await context.addInitScript(() => {
    Object.defineProperty(window, 'BroadcastChannel', { configurable: true, value: undefined });
  });
  const page1 = await context.newPage();
  await openApp(page1);
  await expect(page1.locator('.app-shell')).toHaveAttribute('data-storage-backend', 'indexeddb');
  const original = '# Focus base\n\nSaved through IndexedDB on this device.';
  await fillMarkdown(page1, original);
  await waitForSaved(page1);

  const page2 = await context.newPage();
  await openApp(page2);
  await expect(await editor(page2)).toHaveValue(original);

  await fillMarkdown(page1, '# Focus changed\n\nThis change is visible after the other tab regains focus.');
  await waitForSaved(page1);
  await page2.waitForTimeout(300);
  await expect(page2.locator('.draft-banner--conflict')).toHaveCount(0);
  await page2.evaluate(() => window.dispatchEvent(new Event('focus')));
  await expect(page2.locator('.draft-banner--conflict')).toContainText('changed in another tab', { timeout: 5000 });
  await expect(await editor(page2)).toHaveValue(original);
});

test('a failed restore keeps the previous-draft backup and the current draft until retry succeeds', async ({ page }) => {
  await openApp(page);
  const original = '# Recovery original\n\nKeep this source available until a restore is persisted.';
  await fillMarkdown(page, original);
  await waitForSaved(page);

  await page.locator('details.file-menu summary').click();
  await page.getByRole('button', { name: 'New deck…', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'Create a new deck?' });
  await dialog.getByRole('button', { name: 'Create new deck' }).click();
  await expect(dialog).toBeHidden();
  await expect(await editor(page)).toHaveValue(/# New deck/);
  await waitForSaved(page);
  const current = await (await editor(page)).inputValue();
  await expect(page.locator('.draft-banner--recovery')).toContainText('previous draft is available');

  await page.evaluate(() => {
    const originalPut = IDBObjectStore.prototype.put;
    (window as unknown as { __restorePut?: typeof originalPut }).__restorePut = originalPut;
    IDBObjectStore.prototype.put = function () {
      throw new DOMException('Quota exceeded for restore test', 'QuotaExceededError');
    };
  });
  await page.getByRole('button', { name: 'Restore previous deck' }).click();
  await expect(page.locator('.draft-banner--error')).toContainText('previous draft copy is still available');
  await expect(page.locator('.draft-banner--recovery')).toBeVisible();
  await expect(await editor(page)).toHaveValue(current);

  await page.evaluate(() => {
    const originalPut = (window as unknown as { __restorePut?: IDBObjectStore['put'] }).__restorePut;
    if (originalPut) IDBObjectStore.prototype.put = originalPut;
  });
  await page.reload();
  await waitForDeck(page);
  await expect(await editor(page)).toHaveValue(current);
  await expect(page.locator('.draft-banner--recovery')).toBeVisible();
  await page.getByRole('button', { name: 'Restore previous deck' }).click();
  await expect(await editor(page)).toHaveValue(original);
  await waitForSaved(page);
  await expect(page.locator('.draft-banner--recovery')).toBeHidden();
});

test('imports a >1 MB valid JSON envelope when decoded Markdown remains below the source limit', async ({ page }) => {
  await openApp(page);
  const markdown = `# Large JSON import\n\n${'"'.repeat(550_000)}`;
  const json = JSON.stringify({
    format: 'marp-live-deck',
    version: 1,
    exportedAt: new Date().toISOString(),
    title: 'Large import',
    markdown,
  });
  const buffer = Buffer.from(json, 'utf8');
  expect(buffer.byteLength).toBeGreaterThan(1_000_000);
  expect(Buffer.byteLength(markdown, 'utf8')).toBeLessThan(1_000_000);

  await page.locator('details.file-menu summary').click();
  const chooserPromise = page.waitForEvent('filechooser');
  await page.getByRole('button', { name: 'Open Markdown or JSON…', exact: true }).click();
  const chooser = await chooserPromise;
  await chooser.setFiles({ name: 'large.json', mimeType: 'application/json', buffer });
  await expect(await editor(page)).toHaveValue(markdown, { timeout: 20000 });
  await expect(page.locator('.draft-banner--error')).toHaveCount(0);
  await waitForSaved(page);
});

test('reload while a save is in flight recovers the text through the synchronous journal', async ({ page }) => {
  page.on('dialog', async dialog => dialog.accept());
  await openApp(page);
  const source = '# In-flight save\n\nReload as soon as the save starts.';
  const load = page.waitForEvent('load');
  await page.evaluate(text => {
    const textarea = document.querySelector('#markdown-editor') as HTMLTextAreaElement;
    textarea.value = text;
    textarea.dispatchEvent(new Event('input', { bubbles: true }));
    const status = document.querySelector('#save-status') as HTMLElement;
    new MutationObserver((_mutations, observer) => {
      if (status.getAttribute('data-save-state') !== 'saving') return;
      observer.disconnect();
      sessionStorage.setItem('saw-saving-state', '1');
      window.location.reload();
    }).observe(status, { attributes: true, attributeFilter: ['data-save-state'] });
  }, source).catch(() => undefined);
  await load;
  await waitForDeck(page);
  expect(await page.evaluate(() => sessionStorage.getItem('saw-saving-state'))).toBe('1');
  await expect(await editor(page)).toHaveValue(source);
  await expect(page.locator('#save-status')).toHaveAttribute('data-save-state', /^(saved|restored)$/, { timeout: 15000 });
  await page.reload();
  await waitForDeck(page);
  await expect(await editor(page)).toHaveValue(source);
});

test('a failed previous-draft backup write is visible and keeps an in-tab recovery copy', async ({ page }) => {
  await openApp(page);
  const original = '# Recovery before failed write\n\nThis copy should be recoverable in this tab.';
  await fillMarkdown(page, original);
  await waitForSaved(page);

  await page.evaluate(() => {
    const originalPut = IDBObjectStore.prototype.put;
    let calls = 0;
    (window as unknown as { __firstPut?: typeof originalPut }).__firstPut = originalPut;
    IDBObjectStore.prototype.put = function (...args: Parameters<IDBObjectStore['put']>) {
      calls += 1;
      if (calls === 1) throw new DOMException('Quota exceeded for recovery test', 'QuotaExceededError');
      return originalPut.apply(this, args);
    };
  });
  await page.locator('details.file-menu summary').click();
  await page.getByRole('button', { name: 'New deck…', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'Create a new deck?' });
  await dialog.getByRole('button', { name: 'Create new deck' }).click();
  await expect(dialog).toBeHidden();
  await expect(await editor(page)).toHaveValue(/# New deck/);
  await expect(page.locator('.draft-banner--recovery')).toContainText('This undo copy is only kept until this tab closes');
  await waitForSaved(page);

  await page.getByRole('button', { name: 'Restore previous deck' }).click();
  await expect(await editor(page)).toHaveValue(original);
  await waitForSaved(page);
});
