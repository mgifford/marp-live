import { expect, test, type Page } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import path from 'node:path';

const WCAG_TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'];

async function waitForDeck(page: Page): Promise<void> {
  await expect(page.locator('#slide-position')).toHaveText(/^Slide \d+ of \d+$/, { timeout: 30000 });
  await expect(page.locator('#save-status')).not.toHaveAttribute('data-save-state', 'loading', { timeout: 10000 });
}

async function projectAssetSetCount(page: Page): Promise<number> {
  return page.evaluate(() => new Promise<number>((resolve, reject) => {
    const request = indexedDB.open('marp-live-project-assets');
    request.onerror = () => reject(request.error);
    request.onsuccess = () => {
      const database = request.result;
      const transaction = database.transaction('asset-sets', 'readonly');
      const count = transaction.objectStore('asset-sets').count();
      count.onerror = () => reject(count.error);
      count.onsuccess = () => {
        database.close();
        resolve(count.result);
      };
    };
  }));
}

async function importThemeFolder(page: Page, folder: string): Promise<void> {
  await page.locator('input[webkitdirectory]').setInputFiles(folder);
  const dialog = page.getByRole('dialog', { name: 'Review authoring project import' });
  await expect(dialog).toBeVisible();
  await expect(dialog.getByRole('button', { name: 'Apply imported project', exact: true })).toBeEnabled();
  await dialog.getByRole('button', { name: 'Apply imported project', exact: true }).click();
  await expect(dialog).toBeHidden();
  await expect(page.getByRole('alert')).toContainText('1 local asset stored in this browser');
  await waitForDeck(page);
}

test.beforeEach(async ({ page }) => {
  await page.route('https://**/*', route => route.abort());
  await page.goto('./');
  await waitForDeck(page);
});

test('Project asset storage lists retained sets and deletes session and current sets safely', async ({ page }) => {
  const folder = path.resolve('tests/fixtures/compatibility/theme-assets');
  await importThemeFolder(page, folder);

  const [audience] = await Promise.all([
    page.waitForEvent('popup'),
    page.getByRole('button', { name: 'Open audience view', exact: true }).click(),
  ]);
  await expect(audience.locator('.audience-status')).toHaveText(/^Slide \d+ of \d+/, { timeout: 30000 });
  await audience.close();

  await importThemeFolder(page, folder);
  expect(await projectAssetSetCount(page)).toBe(2);

  await page.locator('details.advanced:not(.file-menu) > summary').click();
  await page.getByRole('button', { name: 'Manage project assets…', exact: true }).click();
  const manager = page.getByRole('dialog', { name: 'Project asset storage' });
  await expect(manager).toBeVisible();
  await expect(manager.getByRole('heading', { name: 'Project asset storage' })).toBeFocused();
  await expect(manager.locator('.asset-set-item')).toHaveCount(2);
  await expect(manager).toContainText('Current project');
  await expect(manager).toContainText('used by 1 saved session');

  const axe = await new AxeBuilder({ page }).exclude('iframe').withTags(WCAG_TAGS).analyze();
  expect(axe.violations).toEqual([]);

  const sessionSetDelete = manager.getByRole('button', {
    name: /Delete project asset set created .*used by 1 saved session/,
  });
  await expect(sessionSetDelete).toHaveCount(1);
  await sessionSetDelete.click();
  const confirm = page.getByRole('dialog', { name: 'Delete project asset set?' });
  await expect(confirm).toBeVisible();
  await expect(confirm).toContainText('saved session');
  await expect(confirm).toContainText('The Markdown source and registered theme CSS are not changed.');
  await confirm.getByRole('button', { name: 'Cancel', exact: true }).click();
  await expect(confirm).toBeHidden();
  await expect(sessionSetDelete).toBeFocused();

  await sessionSetDelete.click();
  await expect(confirm).toBeVisible();
  await confirm.getByRole('button', { name: 'Delete asset set', exact: true }).click();
  await expect(confirm).toBeHidden();
  await expect(manager.locator('.asset-set-item')).toHaveCount(1);
  await expect(manager.getByRole('status')).toContainText('Removed 1 saved session reference');
  await expect(manager.getByRole('heading', { name: 'Project asset storage' })).toBeFocused();
  expect(await projectAssetSetCount(page)).toBe(1);
  const sessions = await page.evaluate(() =>
    JSON.parse(localStorage.getItem('marp-live:audience-sessions:v1') ?? '[]') as { assetSetId?: string }[],
  );
  expect(sessions.every(session => !session.assetSetId)).toBe(true);

  const currentSetDelete = manager.getByRole('button', {
    name: /Delete project asset set created .*Current project/,
  });
  await expect(currentSetDelete).toHaveCount(1);
  await currentSetDelete.click();
  await expect(confirm).toBeVisible();
  await expect(confirm).toContainText('current project set');
  await confirm.getByRole('button', { name: 'Delete asset set', exact: true }).click();
  await expect(confirm).toBeHidden();
  await expect(manager.locator('.asset-set-item')).toHaveCount(0);
  await expect(manager).toContainText('No stored project asset sets.');
  await expect(manager.getByRole('status')).toContainText('The current project asset association was cleared');
  expect(await projectAssetSetCount(page)).toBe(0);
  expect(await page.evaluate(() => localStorage.getItem('marp-live:current-project-assets:v1'))).toBeNull();

  await manager.getByRole('button', { name: 'Close', exact: true }).click();
  await expect(manager).toBeHidden();
  await expect(page.locator('details.advanced:not(.file-menu) > summary')).toBeFocused();
});
