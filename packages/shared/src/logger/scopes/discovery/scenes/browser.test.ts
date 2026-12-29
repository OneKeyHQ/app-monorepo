import { BrowserScene } from './browser';

const logTypes = expect.arrayContaining([
  expect.objectContaining({ type: 'server' }),
  expect.objectContaining({ type: 'local' }),
]);

describe('BrowserScene', () => {
  describe.each([
    'addBookmark',
    'removeBookmark',
    'pinTab',
    'unpinTab',
  ] as const)('%s', (event) => {
    it.each([
      // The loaded results page: its title starts with the typed text.
      [
        'https://www.google.com/search?q=abandon+ability',
        'abandon ability - Google Search',
        'www.google.com/search',
      ],
      // A result opened from that page: the tab has the new address and,
      // until the page reports its own title, still the previous one.
      [
        'https://example.org/wallet-guide?ref=search',
        'abandon ability - Google Search',
        'example.org/wallet-guide',
      ],
      [
        'https://app.uniswap.org/#/swap?token=secret',
        'Uniswap',
        'app.uniswap.org',
      ],
      ['about:blank', 'OneKey', 'about:'],
      ['', 'OneKey', ''],
    ])(
      'logs the page %p by its domain, without the title %p',
      (dappDomain, dappName, loggedDomain) => {
        const scene = new BrowserScene();
        const emitLog = jest
          .spyOn(scene, '_emitLog')
          .mockImplementation(() => undefined);

        scene[event]({ dappDomain, dappName, pinnedTabsAmount: 2 });

        expect(emitLog).toHaveBeenCalledWith(
          event,
          [
            {
              dappDomain: loggedDomain,
              dappName: loggedDomain,
              pinnedTabsAmount: 2,
            },
          ],
          logTypes,
        );
      },
    );
  });
});
