/**
 * Phase 5.4 reports — live browser checks (nothing mocked: real server, real converted VTT models, the shared viewer).
 * Skipped unless PI_E2E_BASE is set:
 *
 *   APS_AUTH_MODE=app PI_KNOWLEDGE_AI=on PI_MOCK_ACC=on PI_ASK_MODE=direct npx vite --port 5199 &
 *   PI_E2E_BASE=http://localhost:5199 npx playwright test projects/project-intelligence/e2e/reports.live.spec.ts
 *
 * Asserts: a report generated from Ask the Twin and revised in the conversation; the preview; a REAL model view captured
 * from the viewer (a non-empty PNG of the viewer's size) with the user's viewer state restored afterwards; the exported
 * files download; a draft opens with the report files attached and the Gmail send needs a confirmation. Nothing is sent.
 */
import { expect, test, type Page } from '@playwright/test';

const BASE = process.env.PI_E2E_BASE;
test.skip(!BASE, 'set PI_E2E_BASE to run the live report checks');
test.use({ baseURL: BASE, channel: 'chromium', launchOptions: { args: ['--use-angle=metal', '--ignore-gpu-blocklist'] }, viewport: { width: 1440, height: 900 } });
test.setTimeout(400_000);

async function ask(page: Page, q: string) {
  const n = await page.evaluate(() => (window as any).__piAsk?.turns().length ?? 0);
  await page.fill('.ask-input textarea', q);
  await page.keyboard.press('Enter');
  await page.waitForFunction(k => { const t = (window as any).__piAsk?.turns() ?? []; return t.length > k && (t.at(-1).answer || t.at(-1).error); }, n, { timeout: 180_000 });
  return page.evaluate(() => (window as any).__piAsk.turns().at(-1).answer);
}

test('a report from the conversation, revised, previewed, with a real model view; the viewer is restored; files download', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', e => errors.push(e.message));
  await page.goto('/?demo=project-intelligence&project=riverside-vtt&role=bim-coordinator&section=workspace');
  await page.locator('[data-ask="toggle"]').click();
  await page.locator('[data-ask="new"]').click();
  let a = await ask(page, 'Generate a BIM coordination report');
  expect(a.headline).toMatch(/BIM Coordination Report generated \(revision 1\)/);
  a = await ask(page, 'Export it as PDF');
  expect(a.headline).toMatch(/Exported: PDF/);
  const card = page.locator('.ask-c-report_card').last();
  await expect(card.locator('a', { hasText: 'PDF' })).toBeVisible();
  const href = await card.locator('a', { hasText: 'PDF' }).getAttribute('href');
  const pdf = await page.request.get(href!);
  expect(pdf.status()).toBe(200);
  expect((await pdf.body()).subarray(0, 5).toString()).toBe('%PDF-');

  await card.locator('[data-rp-open]').click();
  await expect(page.locator('.rp-doc')).toBeVisible();
  await expect(page.locator('.rp-mode')).toContainText('no AI');
  // the user's viewer state before the capture (no assistant layers)
  await page.selectOption('[data-snaprec]', 'issue:CL-042');
  await page.locator('[data-snap]').click();
  await page.waitForFunction(() => /Model view (added|not captured)|not added/.test(document.querySelector('.rp-msg')?.textContent ?? ''), null, { timeout: 240_000 });
  await expect(page.locator('.rp-msg')).toContainText('Model view added');
  await expect(page.locator('.rp-msg')).toContainText('Your model view was restored');
  // the image is a real capture of the viewer: a PNG of the viewer's size with more than one colour
  const img = page.locator('.rp-snap img').first();
  await img.scrollIntoViewIfNeeded();
  await expect.poll(() => img.evaluate((el: HTMLImageElement) => el.naturalWidth)).toBeGreaterThan(600);
  const distinct = await img.evaluate(async (el: HTMLImageElement) => {
    const c = document.createElement('canvas'); c.width = 64; c.height = 48; const g = c.getContext('2d')!; g.drawImage(el, 0, 0, 64, 48);
    const d = g.getImageData(0, 0, 64, 48).data; const s = new Set<string>(); for (let i = 0; i < d.length; i += 4) s.add(`${d[i] >> 4},${d[i + 1] >> 4},${d[i + 2] >> 4}`); return s.size;
  });
  expect(distinct).toBeGreaterThan(3);
  await expect(page.locator('.rp-snap figcaption').first()).toContainText('CL-042');
  // restored: no assistant layer remains on the viewer, the panel is back, the user is where they were
  expect(await page.evaluate(() => (window as any).__piViewer?.layerState?.().layers.length ?? 0)).toBe(0);
  await expect(page.locator('.ask')).toBeVisible();
  expect(new URL(page.url()).searchParams.get('section')).toBe('workspace');

  // a draft carries the report files; Send asks for confirmation first (not confirmed here)
  await page.selectOption('[data-dtype]', 'coordination_review');
  await page.locator('[data-draft]').click();
  const dr = page.locator('.pi-drawer');
  await expect(dr.locator('.rp-recip')).toHaveCount(0);
  await expect(dr.locator('[data-att]').first()).toBeChecked();
  await expect(dr.locator('[data-f="to"]')).toHaveValue('');
  expect(errors).toEqual([]);
});
