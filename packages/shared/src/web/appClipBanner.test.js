import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';

const template = fs.readFileSync(
  path.join(__dirname, 'index.html.ejs'),
  'utf8',
);
const bannerScript = [...template.matchAll(/<script>([\s\S]*?)<\/script>/g)]
  .map((match) => match[1])
  .find((script) => script.includes('app-clip-bundle-id='));

function getBannerMeta(url) {
  const appendChild = jest.fn();
  vm.runInNewContext(bannerScript, {
    location: new URL(url, 'https://app.onekey.so'),
    document: {
      createElement: () => ({}),
      head: { appendChild },
    },
  });
  return appendChild.mock.calls.map(([meta]) => meta);
}

describe('App Clip Smart App Banner', () => {
  test.each([
    '/clip/market?click_id=0123456789ABCDEFGHIJKL&utm_source=website',
    '/r/CODE',
    '/r/CODE/app',
    '/r/CODE/app/swap',
  ])('offers the App Clip on %s', (url) => {
    expect(getBannerMeta(url)).toEqual([
      {
        name: 'apple-itunes-app',
        content:
          'app-id=1609559473, app-clip-bundle-id=so.onekey.wallet.Clip, app-clip-display=card',
      },
    ]);
  });

  test.each(['/market', '/clip/other', '/clip/market/other', '/r/'])(
    'does not offer the App Clip on %s',
    (url) => {
      expect(getBannerMeta(url)).toEqual([]);
    },
  );
});
