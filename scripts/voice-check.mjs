import { chromium } from '@playwright/test';
import assert from 'node:assert/strict';
const browser = await chromium.launch(
  process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : {},
);
try {
  const page = await browser.newPage({ viewport: { width: 320, height: 800 } });
  page.setDefaultTimeout(10000);
  // Substitute only device speech APIs. Ask runs against the real match endpoint.
  await page.addInitScript(() => {
    window.SpeechRecognition = class {
      start() {
        this.onresult({
          results: [[{ transcript: 'Who is the top scorer?' }]],
        });
        this.onend();
      }
      abort() {}
    };
    Object.defineProperty(window, 'speechSynthesis', {
      value: {
        cancel() {},
        speak(s) {
          window.spoken = s.text;
        },
      },
    });
    window.SpeechSynthesisUtterance = class {
      constructor(text) {
        this.text = text;
      }
    };
  });
  await page.goto(process.argv[2] || 'http://127.0.0.1:3100');
  await page.waitForSelector('.online');
  const button = (name) => page.getByRole('button', { name, exact: true });
  await button('Ask the match').click();
  await button('Use microphone').click();
  assert.equal(
    await page.getByPlaceholder('What happened last ball?').inputValue(),
    'Who is the top scorer?',
  );
  assert.equal(await page.locator('.askBox article').count(), 0);
  await button('Ask').click();
  await button('Read answer aloud').click();
  assert.equal(
    await page.evaluate(() => window.spoken),
    await page.locator('.askBox article p').innerText(),
  );
  assert(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  );
  console.log(
    'PASS: simulated speech, editable transcript, real answer and readback',
  );
} finally {
  await browser.close();
}
