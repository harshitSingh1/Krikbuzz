import { chromium } from '@playwright/test';
import assert from 'node:assert/strict';
const browser = await chromium.launch(
  process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : {},
);
try {
  const page = await browser.newPage({ viewport: { width: 320, height: 800 } });
  page.setDefaultTimeout(10000);
  // Use a temporary browser context. No real subscription, fan account or push provider.
  await page.addInitScript(() => {
    // Simulate a separate PiP document without opening OS windows in CI.
    Object.defineProperty(window, 'documentPictureInPicture', {
      configurable: true,
      value: { requestWindow: async () => {
        const frame = document.createElement('iframe');
        frame.id = 'pip-fixture';
        document.body.append(frame);
        return frame.contentWindow;
      } },
    });
    let sub = sessionStorage.getItem('testPush')
      ? {
          endpoint: 'fixture',
          toJSON() {
            return { endpoint: this.endpoint };
          },
          unsubscribe: async () => {
            sub = null;
            return true;
          },
        }
      : null;
    window.decision = 'denied';
    Notification.requestPermission = async () => window.decision;
    PushManager.prototype.getSubscription = async () => sub;
    PushManager.prototype.subscribe = async () =>
      (sub = {
        endpoint: 'fixture',
        toJSON() {
          return { endpoint: this.endpoint };
        },
        unsubscribe: async () => {
          sub = null;
          return true;
        },
      });
  });
  await page.route('**/api/auth/login', (route) =>
    route.fulfill({
      json: {
        token: 'fixture',
        user: { id: 'fixture', name: 'Test Fan', role: 'fan' },
      },
    }),
  );
  await page.route('**/api/push/subscribe', (route) =>
    route.fulfill({
      json: { expiresAt: new Date(Date.now() + 600000).toISOString() },
    }),
  );
  await page.route('**/api/push/unsubscribe', (route) =>
    route.fulfill({ status: 204 }),
  );
  await page.route('**/api/matches/demo/predictions/me', (route) =>
    route.fulfill({ json: { predictions: [] } }),
  );
  await page.goto(process.argv[2] || 'http://127.0.0.1:3100');
  await page.waitForFunction(() => navigator.serviceWorker.controller);
  const button = (name) => page.getByRole('button', { name, exact: true });
  await button('Floating score').click();
  await page.frameLocator('#pip-fixture').getByText(/Innings [12]/).waitFor();
  await button('Close floating score').click();
  await page.locator('#pip-fixture').evaluate(el => el.remove());
  await button('Sign in for wicket alerts').click();
  const dialog = page.getByRole('dialog');
  await dialog.getByLabel('Email').fill('fixture@example.invalid');
  await dialog.getByLabel('Password').fill('test-only-password');
  await dialog.getByRole('button', { name: 'Sign in', exact: true }).click();
  await button('Wicket alerts · 10 min').click();
  await page.getByText(/Allow notifications/).waitFor();
  await page.evaluate(() => {
    window.decision = 'default';
  });
  await button('Wicket alerts · 10 min').click();
  await page.getByText(/No decision yet/).waitFor();
  await page.evaluate(() => {
    window.decision = 'granted';
  });
  await button('Wicket alerts · 10 min').click();
  await page.getByText(/Registered until/).waitFor();
  assert.equal(await page.getByRole('button', { name: /Send test alert|Test in background/i }).count(), 0);
  const push = (seq) => page.context().serviceWorkers()[0].evaluate(async seq => {
      const calls = [];
      self.registration.showNotification = async (_, options) => {
        calls.push(options);
        if (seq === 43 && options.tag) throw Error('Unsupported options');
      };
      const data = { seq, title: 'Wicket!', body: 'Delhi #4' };
      {
        let task;
        self.dispatchEvent(
          Object.assign(new Event('push'), {
            data: { json: () => data },
            waitUntil: (p) => {
              task = p;
            },
          }),
        );
        await task;
      }
      return calls;
    }, seq);
  assert.equal((await push(42))[0].tag, 'krik-wicket-42');
  await page.locator('.wicketAlert').waitFor();
  assert.match(await page.locator('.wicketAlert').innerText(), /Delhi #4/);
  const originalTitle = await page.title();
  await page.evaluate(() => {
    Object.defineProperty(document, 'hidden', { configurable: true, value: true });
    document.dispatchEvent(new Event('visibilitychange'));
  });
  const calls = await push(43);
  assert.equal(calls[0].tag, 'krik-wicket-43');
  assert.deepEqual(calls[1], { body: 'Delhi #4' });
  await page.waitForFunction(() => document.title.includes('Wicket!'));
  await page.evaluate(() => {
    delete document.hidden;
    document.dispatchEvent(new Event('visibilitychange'));
  });
  await page.waitForFunction(title => document.title === title, originalTitle);
  await page.evaluate(() => sessionStorage.setItem('testPush', 'yes'));
  await page.route('**/api/push/status', (route) =>
    route.fulfill({
      json: { expiresAt: new Date(Date.now() + 600000).toISOString() },
    }),
  );
  await page.reload();
  await button('Stop wicket alerts').click();
  await button('Sign in for wicket alerts').waitFor();
  await page.route('**/api/push/status', (route) =>
    route.fulfill({ json: { expiresAt: null } }),
  );
  await page.reload();
  await page.getByText(/No active alerts/).waitFor();
  assert(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  );
  const worker = page.context().serviceWorkers()[0];
  const r = await worker.evaluate(async () => {
    let shown, opened;
    self.registration.showNotification = async (title, opts) => {
      shown = { title, opts };
    };
    self.clients.matchAll = async () => [];
    self.clients.openWindow = async (url) => {
      opened = url;
    };
    const dispatch = async (type, data) => {
      let task;
      self.dispatchEvent(
        Object.assign(new Event(type), data, {
          waitUntil: (p) => {
            task = p;
          },
        }),
      );
      await task;
    };
    await dispatch('push', {
      data: { json: () => ({ seq: 12, title: 'Wicket!', body: 'A' }) },
    });
    await dispatch('notificationclick', { notification: { close() {} } });
    return { shown, opened };
  });
  assert.equal(r.shown.opts.tag, 'krik-wicket-12');
  assert.equal(r.shown.opts.requireInteraction, true);
  assert.equal(r.opened, '/');
  console.log(
    'PASS: simulated floating score, tab switch, title reset, persistent background notifications, opt-in and click',
  );
} finally {
  await browser.close();
}
