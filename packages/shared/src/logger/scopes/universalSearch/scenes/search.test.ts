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
  it('logs query metrics without the query', () => {
    const scene = new SearchScene();
    const emitLog = emitWith(scene);

    scene.universalSearchQuery({
      source: EUniversalSearchSource.Wallet,
      searchText: '0x2a5bd3b8e5f2c4f3c1d0d4e09a4b3a1f3e5c6d7e',
      resultCount: 2,
      exposedTypes: 'address:1,market:1',
    });

    expect(emitLog).toHaveBeenCalledWith(
      'universalSearchQuery',
      [
        {
          source: EUniversalSearchSource.Wallet,
          resultCount: 2,
          exposedTypes: 'address:1,market:1',
        },
      ],
      logTypes,
    );
  });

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
    [EUniversalSearchType.Address, 'address', 'account-1', 'Account #1'],
    [EUniversalSearchType.AccountAssets, 'myAssets', '0xtoken', 'USDC'],
  ])(
    'logs only the type of a %s click, a row from the wallet',
    (type, trackingType, itemId, itemTitle) => {
      const scene = new SearchScene();
      const emitLog = emitWith(scene);

      scene.universalSearchClick({
        source: EUniversalSearchSource.Wallet,
        searchText: 'account',
        type,
        itemId,
        itemTitle,
      });

      expect(emitLog).toHaveBeenCalledWith(
        'universalSearchClick',
        [{ source: EUniversalSearchSource.Wallet, type: trackingType }],
        logTypes,
      );
    },
  );

  it('logs the web search row without its title, which is the query', () => {
    const scene = new SearchScene();
    const emitLog = emitWith(scene);

    scene.universalSearchClick({
      source: EUniversalSearchSource.Browser,
      searchText: 'my seed words',
      type: EUniversalSearchType.Dapp,
      itemId: SEARCH_ITEM_ID,
      itemTitle: 'Search "my seed words"',
    });

    expect(emitLog).toHaveBeenCalledWith(
      'universalSearchClick',
      [
        {
          source: EUniversalSearchSource.Browser,
          type: 'dApps',
          itemId: SEARCH_ITEM_ID,
        },
      ],
      logTypes,
    );
  });
});
