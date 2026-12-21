import { chromium } from '@playwright/test';
import assert from 'node:assert/strict';
const browser = await chromium.launch(
  process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : {},
);
try {
  const ctx = await browser.newContext();
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.setDefaultTimeout(10000);
  const base = 'http://127.0.0.1:3100';
  await page.goto(base);
  await page.waitForSelector('.online');
  await page.waitForSelector('.hero');
  await page.evaluate(() => document.fonts.ready);
  const btn = (name) => page.getByRole('button', { name, exact: true });
  const check = async () =>
    assert(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    );
  for (const width of [1280, 768, 320, 360, 390]) {
    await page.setViewportSize({ width, height: 850 });
    await check();
    if (process.env.SHOTS)
      await page.screenshot({ path: '../ui' + width + '.png' });
    for (const name of ['Scorecard', 'Overs', 'Ball by ball']) {
      await btn(name).click();
      await check();
    }
  }
  await btn('Dark theme').click();
  await btn('Wickets').click();
  await btn('All').click();
  await btn('Sign in').click();
  const dialog = page.getByRole('dialog');
  await dialog.getByText('New here?', { exact: false }).click();
  await dialog.getByLabel('Name', { exact: true }).fill('Browser test');
  const email = 'ui-' + crypto.randomUUID() + '@example.invalid';
  const password = crypto.randomUUID();
  async function enter(label) {
    await dialog.getByLabel('Email').fill(email);
    await dialog.getByLabel('Password').fill(password);
    await dialog.getByRole('button', { name: label, exact: true }).click();
    await btn('Browser test').click();
    await btn('Sign out').click();
    await dialog.waitFor({ state: 'hidden' });
  }
  await enter('Create account');
  await btn('Sign in').click();
  await enter('Sign in');
  const seq = async () =>
    Number(await page.locator('.hero').getAttribute('data-seq'));
  await ctx.setOffline(true);
  await page.getByText('Offline', { exact: true }).waitFor();
  const before = await seq();
  await page.waitForTimeout(5400);
  assert.equal(before, await seq());
  await ctx.setOffline(false);
  await page.waitForSelector('.online');
  await page.waitForFunction(
    (s) => Number(document.querySelector('.hero').dataset.seq) >= s + 2,
    before,
  );
  assert.deepEqual(errors, []);
  console.log(
    'PASS: viewport checks, tabs, authentication, reconnect',
    before,
    await seq(),
  );
} finally {
  await browser.close();
}
