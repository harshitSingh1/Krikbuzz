import { chromium } from '@playwright/test';
import assert from 'node:assert/strict';
const base = process.argv[2] || 'http://127.0.0.1:3100';
const browser = await chromium.launch(
  process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : {},
);
try {
  const ctx = await browser.newContext({
    viewport: { width: 360, height: 780 },
  });
  ctx.setDefaultTimeout(15000);
  let page = await ctx.newPage();
  await page.goto(base);
  await page.waitForSelector('.online');
  await page.waitForFunction(
    () =>
      navigator.serviceWorker?.controller &&
      localStorage.getItem('krikbuzz:demo:score:v1'),
  );
  const paths = await page.evaluate(async () => {
    const name = (await caches.keys()).find((n) =>
      n.startsWith('krikbuzz-shell-'),
    );
    return (await (await caches.open(name)).keys()).map(
      (r) => new URL(r.url).pathname,
    );
  });
  assert(paths.includes('/index.html') && paths.includes('/krik-512.png'));
  assert(!paths.some((p) => /^\/(api|ws)/.test(p)));
  await ctx.setOffline(true);
  const offline = () => page.getByText('Offline', { exact: true }).waitFor();
  await offline();
  const seq = async () =>
    Number(await page.locator('.hero').getAttribute('data-seq'));
  const before = await seq();
  const card = async () => {
    await page.getByRole('button', { name: 'Scorecard', exact: true }).click();
    return page.locator('.sheet').first().innerText();
  };
  const score = await card();
  await page.close();
  page = await ctx.newPage();
  const cursors = [];
  page.on('websocket', (ws) =>
    cursors.push(Number(new URL(ws.url()).searchParams.get('since'))),
  );
  await page.goto(base);
  await offline();
  assert.equal(await seq(), before);
  assert.equal(await card(), score);
  assert.match(await page.locator('.notice').innerText(), /Last ball/);
  assert(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  );
  await page.waitForTimeout(8100);
  assert.equal(await seq(), before);
  await ctx.setOffline(false);
  await page.waitForSelector('.online');
  await page.waitForFunction(
    (n) => Number(document.querySelector('.hero')?.dataset.seq) >= n + 3,
    before,
  );
  assert.equal(cursors[0], before);
  console.log(
    'PASS: offline reopen, scorecard and replay',
    before,
    await seq(),
  );
} finally {
  await browser.close();
}
