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
    const android = await browser.newContext({
      ...devices['Pixel 7'],
      locale: 'en-US',
      serviceWorkers: 'block',
    });
    const restrictToLocal = (tab) =>
      tab.route('**/*', (route) =>
        new URL(route.request().url()).origin === origin
          ? route.continue()
          : route.abort(),
      );
    await restrictToLocal(android);
    // The intent must carry a fresh click ID on every tap. Only UTM goes to Play.
    const tapOpen = async () => {
      const tab = await android.newPage();
      await tab.goto(
        `${origin}/market?utm_source=test&click_id=spoof&web_instance_id=spoof`,
        { waitUntil: 'domcontentloaded' },
      );
      const open = tab.getByTestId('web-open-in-app-banner-open');
      await open.waitFor({ state: 'visible' });
      const cdp = await tab.context().newCDPSession(tab);
      await cdp.send('Page.enable');
      const intent = new Promise((resolve, reject) => {
        const timeout = setTimeout(
          () => reject(new Error('Missing Android intent')),
          5000,
        );
        cdp.on('Page.frameRequestedNavigation', ({ url }) => {
          if (url.startsWith('intent://web_open')) {
            clearTimeout(timeout);
            resolve(new URL(url));
          }
        });
      });
      const [link] = await Promise.all([intent, open.tap()]);
      await tab.close();
      return link;
    };
    const first = await tapOpen();
    const second = await tapOpen();
    const instanceId = first.searchParams.get('web_instance_id');
    const uuid = /^[0-9a-f-]{36}$/iu;
    assert.match(instanceId, uuid);
    assert.equal(second.searchParams.get('web_instance_id'), instanceId);
    for (const intent of [first, second]) {
      assert.match(intent.searchParams.get('click_id'), uuid);
      assert.match(intent.hash, /market_referrer=utm_source%3Dtest/u);
      assert.doesNotMatch(intent.hash, /click_id|web_instance_id/u);
    }
    assert.notEqual(
      first.searchParams.get('click_id'),
      second.searchParams.get('click_id'),
    );

    const page = await android.newPage();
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

    // Safari can cache the original meta before the Web instance ID is ready.
    const safari = await browser.newPage({
      ...devices['iPhone 13'],
      serviceWorkers: 'block',
    });
    await restrictToLocal(safari);
    await safari.goto(`${origin}/market`, { waitUntil: 'domcontentloaded' });
    const meta = safari.locator(
      'meta[name="apple-itunes-app"][content*="web_instance_id="]',
    );
    await meta.waitFor({ state: 'attached' });
    const earlyId = await meta.getAttribute('data-click-id');
    const link = new URL(
      (await meta.getAttribute('content')).split('app-argument=')[1],
    );
    assert.match(earlyId, uuid);
    assert.equal(link.searchParams.get('click_id'), earlyId);
    assert.match(link.searchParams.get('web_instance_id'), uuid);
  } finally {
    await browser.close();
  }
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
