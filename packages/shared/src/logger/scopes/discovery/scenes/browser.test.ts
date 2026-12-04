import { BrowserScene } from './browser';

const logTypes = expect.arrayContaining([
  expect.objectContaining({ type: 'server' }),
  expect.objectContaining({ type: 'local' }),
]);

const WEB_SEARCH = 'www.google.com/search';

describe('BrowserScene', () => {
  describe.each([
    'addBookmark',
    'removeBookmark',
    'pinTab',
    'unpinTab',
  ] as const)('%s', (event) => {
    function expectLogged(
      page: { dappDomain: string; dappName: string },
      logged: { dappDomain: string; dappName: string },
    ) {
      const scene = new BrowserScene();
      const emitLog = jest
        .spyOn(scene, '_emitLog')
        .mockImplementation(() => undefined);

      scene[event]({ ...page, pinnedTabsAmount: 2 });

      expect(emitLog).toHaveBeenCalledWith(
        event,
        [{ ...logged, pinnedTabsAmount: 2 }],
        logTypes,
      );
    }

    it.each([
      // The loaded results page: its title starts with the query.
      [
        'https://www.google.com/search?q=abandon+ability',
        'abandon ability - Google Search',
      ],
      // A search tab before the page reports its title: the typed text.
      ['https://www.google.com/search?q=abandon%20ability', 'abandon ability'],
      // Reopened from history, with `q` after other parameters.
      [
        'https://www.google.com/search?client=safari&q=abandon+ability',
        'abandon ability - Google Search',
      ],
    ])(
      'keeps the query of the web search page %p out',
      (dappDomain, dappName) => {
        expectLogged(
          { dappDomain, dappName },
          { dappDomain: WEB_SEARCH, dappName: WEB_SEARCH },
        );
      },
    );

    it.each([
      [
        'https://app.uniswap.org/#/swap?token=secret',
        'Uniswap',
        'app.uniswap.org',
      ],
      ['https://www.google.com/', 'Google', 'www.google.com'],
      // Addresses that would open a web search if typed into the address bar.
      ['about:blank', 'OneKey', 'about:'],
      ['http://intranet/wiki?page=1', 'Wiki', 'intranet/wiki'],
      ['', 'OneKey', ''],
    ])(
      'keeps the domain and title of the page %p',
      (dappDomain, dappName, loggedDomain) => {
        expectLogged(
          { dappDomain, dappName },
          { dappDomain: loggedDomain, dappName },
        );
      },
    );
  });
});
