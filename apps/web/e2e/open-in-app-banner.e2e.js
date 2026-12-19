// Run against a local web build with WEB_PORT set to its port.
const assert = require('node:assert/strict');

const { chromium, devices } = require('playwright-core');

const {
  findChromiumExecutable,
} = require('../../../development/perf-ci/lib/chromium');

async function main() {
  const origin = new URL(
    `http://127.0.0.1:${Number(process.env.WEB_PORT || 3000)}`,
  ).origin;
  const browser = await chromium.launch({
    executablePath: findChromiumExecutable() || undefined,
    chromiumSandbox: true,
  });
  try {
    const page = await browser.newPage({
      ...devices['Pixel 7'],
      locale: 'en-US',
      serviceWorkers: 'block',
    });
    await page.route('**/*', (route) =>
      new URL(route.request().url()).origin === origin
        ? route.continue()
        : route.abort(),
    );
    const banner = page.getByTestId('web-open-in-app-banner');
    const close = page.getByTestId('web-open-in-app-banner-close');
    await page.goto(`${origin}/market`, { waitUntil: 'domcontentloaded' });
    await close.waitFor({ state: 'visible' });
    await page.waitForLoadState('networkidle');
    assert.ok(await close.getAttribute('aria-label'));
    // A mouse click misses the mobile tooltip consuming the first touch.
    await close.tap();
    await banner.waitFor({ state: 'hidden', timeout: 5000 });
    await page.reload({ waitUntil: 'domcontentloaded' });
    await page
      .getByText('Trending', { exact: true })
      .filter({ visible: true })
      .first()
      .waitFor();
    assert.equal(await banner.isVisible(), false);
  } finally {
    await browser.close();
  }
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
