import { SEARCH_ITEM_ID } from '@onekeyhq/shared/src/consts/discovery';
import {
  EUniversalSearchSource,
  EUniversalSearchType,
} from '@onekeyhq/shared/types/search';

import { SearchScene } from './search';

function emitWith(scene: SearchScene) {
  return jest.spyOn(scene, '_emitLog').mockImplementation(() => undefined);
}

const logTypes = expect.arrayContaining([
  expect.objectContaining({ type: 'server' }),
  expect.objectContaining({ type: 'local' }),
]);

describe('SearchScene', () => {
  it('logs query metrics without the query or wallet matches', () => {
    const scene = new SearchScene();
    const emitLog = emitWith(scene);

    scene.universalSearchQuery({
      source: EUniversalSearchSource.Wallet,
      searchText: '0x2a5bd3b8e5f2c4f3c1d0d4e09a4b3a1f3e5c6d7e',
      resultCount: 6,
      exposedTypes: 'address:1,market:2,myAssets:2,helpCenter:1',
    });

    expect(emitLog).toHaveBeenCalledWith(
      'universalSearchQuery',
      [
        {
          source: EUniversalSearchSource.Wallet,
          resultCount: 3,
          exposedTypes: 'market:2,helpCenter:1',
        },
      ],
      logTypes,
    );
  });

  it.each([
    ['', 0],
    ['myAssets:1', 1],
  ])(
    'logs an empty breakdown for %p with %p results',
    (exposedTypes, resultCount) => {
      const scene = new SearchScene();
      const emitLog = emitWith(scene);

      scene.universalSearchQuery({
        source: EUniversalSearchSource.Wallet,
        searchText: 'usdc',
        resultCount,
        exposedTypes,
      });

      expect(emitLog).toHaveBeenCalledWith(
        'universalSearchQuery',
        [
          {
            source: EUniversalSearchSource.Wallet,
            resultCount: 0,
            exposedTypes: '',
          },
        ],
        logTypes,
      );
    },
  );

  it('logs a public result click without the query', () => {
    const scene = new SearchScene();
    const emitLog = emitWith(scene);

    scene.universalSearchClick({
      source: EUniversalSearchSource.Browser,
      searchText: 'eth',
      type: EUniversalSearchType.V2MarketToken,
      itemId: 'eth',
      itemTitle: 'ETH',
    });

    expect(emitLog).toHaveBeenCalledWith(
      'universalSearchClick',
      [
        {
          source: EUniversalSearchSource.Browser,
          type: 'market',
          itemId: 'eth',
          itemTitle: 'ETH',
        },
      ],
      logTypes,
    );
  });

  it.each([
    [EUniversalSearchType.Address, 'account-1', 'Account #1'],
    [EUniversalSearchType.AccountAssets, '0xtoken', 'USDC'],
  ])(
    'does not log a %s click, a match from the wallet',
    (type, itemId, itemTitle) => {
      const scene = new SearchScene();
      const emitLog = emitWith(scene);

      scene.universalSearchClick({
        source: EUniversalSearchSource.Wallet,
        searchText: 'account',
        type,
        itemId,
        itemTitle,
      });

      expect(emitLog).not.toHaveBeenCalled();
    },
  );

  it.each([
    [
      'the web search row',
      'my seed words',
      SEARCH_ITEM_ID,
      'Search "my seed words"',
    ],
    [
      'the row of a typed address',
      'https://example.com/reset?token=test',
      '',
      'Visit external site https://example.com/reset?token=test',
    ],
    [
      'the row of an address typed without a protocol',
      'example.com/reset?token=test',
      '',
      'Visit external site https://example.com/reset?token=test',
    ],
  ])(
    'logs %s without its title, which holds the query',
    (_, searchText, itemId, itemTitle) => {
      const scene = new SearchScene();
      const emitLog = emitWith(scene);

      scene.universalSearchClick({
        source: EUniversalSearchSource.Browser,
        searchText,
        type: EUniversalSearchType.Dapp,
        itemId,
        itemTitle,
      });

      expect(emitLog).toHaveBeenCalledWith(
        'universalSearchClick',
        [{ source: EUniversalSearchSource.Browser, type: 'dApps', itemId }],
        logTypes,
      );
    },
  );

  it('logs a listed dApp with its ID and title', () => {
    const scene = new SearchScene();
    const emitLog = emitWith(scene);

    scene.universalSearchClick({
      source: EUniversalSearchSource.Browser,
      searchText: 'uni',
      type: EUniversalSearchType.Dapp,
      itemId: 'uniswap',
      itemTitle: 'Uniswap',
    });

    expect(emitLog).toHaveBeenCalledWith(
      'universalSearchClick',
      [
        {
          source: EUniversalSearchSource.Browser,
          type: 'dApps',
          itemId: 'uniswap',
          itemTitle: 'Uniswap',
        },
      ],
      logTypes,
    );
  });
});
