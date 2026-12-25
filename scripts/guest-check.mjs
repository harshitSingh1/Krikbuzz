// Read-only by default. Each run uses a new non-persistent Chromium context.
import { chromium } from '@playwright/test';
import assert from 'node:assert/strict';

const origin = new URL(process.argv[2]).origin;
assert(origin.startsWith('https://'));
const browser = await chromium.launch(
  process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : {},
);
try {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 } });
  assert.deepEqual(await context.cookies(), []);
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', e => errors.push(e.name));
  const response = await page.goto(origin, { timeout: 120000 });
  assert(response?.ok());
  await page.locator('.online').waitFor({ timeout: 90000 });
  const first = Number(await page.locator('.hero').getAttribute('data-seq'));
  assert(first > 0);
  await page.waitForFunction(
    seq => Number(document.querySelector('.hero')?.dataset.seq) >= seq + 2,
    first, { timeout: 15000 },
  );
  const button = name => page.getByRole('button', { name, exact: true });
  await button('Scorecard').click();
  await page.locator('.sheet').first().waitFor();
  await button('Ask the match').click();
  await button('Who is the top scorer?').click();
  const answer = await page.locator('.askBox article p').innerText({ timeout: 12000 });
  assert.match(answer, /leads with|are tied on|no batter has scored/i);
  assert.deepEqual(errors, []);
  console.log('PASS: incognito mobile guest, live sequence', first, 'to',
    await page.locator('.hero').getAttribute('data-seq'), 'scorecard and top scorer');
} finally {
  await browser.close();
}
