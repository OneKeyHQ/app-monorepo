/** @jest-environment jsdom */

import type { ReactElement } from 'react';

import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
} from '@testing-library/react';

import { SEARCH_ITEM_ID } from '@onekeyhq/shared/src/consts/discovery';
import { OneKeyLocalError } from '@onekeyhq/shared/src/errors';
import { EEnterMethod } from '@onekeyhq/shared/src/logger/scopes/discovery/scenes/dapp';
import { SearchScene } from '@onekeyhq/shared/src/logger/scopes/universalSearch/scenes/search';
import platformEnv from '@onekeyhq/shared/src/platformEnv';
import uriUtils from '@onekeyhq/shared/src/utils/uriUtils';
import {
  EUniversalSearchSource,
  EUniversalSearchType,
  type IUniversalSearchDapp,
} from '@onekeyhq/shared/types/search';

import { UniversalSearchDappItem } from './UniversalSearchDappItem';

/*
yarn jest packages/kit/src/views/UniversalSearch/components/SearchResultItems/UniversalSearchDappItem.test.tsx
*/

// The public BIP39 test vector.
const TEST_MNEMONIC =
  'abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon about';

type IShownDialog = {
  renderContent: ReactElement;
  onOpen: () => void;
  onCloseStart: () => void;
  onConfirm: (dialog: { preventClose: () => void }) => void;
  onClose: (extra?: { flag?: string }) => void;
};

const mockHandleWebSite = jest.fn();
const mockAddIntoRecentSearchList = jest.fn();
const mockUniversalSearchClick = jest.fn();
const mockOpenUrlExternal = jest.fn();
const mockOpenUrlInSystemBrowser = jest.fn(async (_url: string) => true);
const mockShowDialog = jest.fn<void, [IShownDialog]>();
const mockIsWalletSecretSearchInput = jest.fn(
  async (input: string) => input === TEST_MNEMONIC,
);

jest.mock('react-native', () => ({
  StyleSheet: { hairlineWidth: 1 },
}));

jest.mock('react-intl', () => ({
  useIntl: () => ({ formatMessage: ({ id }: { id: string }) => id }),
}));

jest.mock('@onekeyhq/components', () => ({
  Dialog: { show: (props: IShownDialog) => mockShowDialog(props) },
  Icon: () => null,
  Image: Object.assign(() => null, { Fallback: () => null }),
  SizableText: ({ children }: { children: string }) => children,
  YStack: ({ children }: { children: ReactElement }) => children,
}));

jest.mock('@onekeyhq/kit/src/components/ListItem', () => {
  const ReactModule = jest.requireActual<typeof import('react')>('react');
  const ListItem = ({ onPress }: { onPress?: () => void }) =>
    ReactModule.createElement('button', {
      'data-testid': 'dapp-result',
      onClick: onPress,
    });
  return { ListItem };
});

jest.mock('@onekeyhq/kit/src/background/instance/backgroundApiProxy', () => ({
  __esModule: true,
  default: {
    serviceDiscovery: {
      isWalletSecretSearchInput: (input: string) =>
        mockIsWalletSecretSearchInput(input),
    },
  },
}));

jest.mock('@onekeyhq/kit/src/states/jotai/contexts/universalSearch', () => ({
  useUniversalSearchActions: () => ({
    current: {
      addIntoRecentSearchList: mockAddIntoRecentSearchList,
    },
  }),
}));

jest.mock('../../../Discovery/hooks/useWebSiteHandler', () => ({
  useWebSiteHandler: () => mockHandleWebSite,
}));

jest.mock('@onekeyhq/shared/src/utils/openUrlUtils', () => ({
  openUrlExternal: (url: string) => {
    mockOpenUrlExternal(url);
  },
  openUrlInSystemBrowser: (url: string) => mockOpenUrlInSystemBrowser(url),
}));

jest.mock('@onekeyhq/shared/src/logger/logger', () => ({
  defaultLogger: {
    universalSearch: {
      search: {
        universalSearchClick: (params: unknown) => {
          mockUniversalSearchClick(params);
        },
      },
    },
  },
}));

function buildGoogleSearchItem(input: string): IUniversalSearchDapp {
  return {
    type: EUniversalSearchType.Dapp,
    payload: {
      dappId: SEARCH_ITEM_ID,
      name: `Search "${input}"`,
      url: uriUtils.buildGoogleSearchUrl(input),
      logo: '',
      description: '',
      networkIds: [],
      tags: [],
    },
  };
}

const dappItem: IUniversalSearchDapp = {
  type: EUniversalSearchType.Dapp,
  payload: {
    dappId: 'uniswap',
    name: 'Uniswap',
    url: 'https://app.uniswap.org',
    logo: '',
    description: '',
    networkIds: [],
    tags: [],
  },
};

// The row the server returns for a typed address. It has no ID.
function buildTypedAddressItem(dappId?: string): IUniversalSearchDapp {
  const url = 'https://example.com/reset?token=test';
  return {
    type: EUniversalSearchType.Dapp,
    payload: {
      ...dappItem.payload,
      dappId: dappId as string,
      name: `Visit external site ${url}`,
      url,
      isExactUrl: true,
    },
  };
}

// What the logger scene sends for the click the row reported.
function getLoggedClick() {
  const scene = new SearchScene();
  const emitLog = jest
    .spyOn(scene, '_emitLog')
    .mockImplementation(() => undefined);
  expect(mockUniversalSearchClick).toHaveBeenCalledTimes(1);
  scene.universalSearchClick(mockUniversalSearchClick.mock.calls[0][0]);
  return emitLog.mock.calls[0][1];
}

// Presses the row, then lets the credential check and both delayed steps run.
async function pressItem(
  item: IUniversalSearchDapp,
  getSearchInput: () => string,
) {
  const { getByTestId, unmount } = render(
    <UniversalSearchDappItem
      item={item}
      getSearchInput={getSearchInput}
      source={EUniversalSearchSource.Browser}
    />,
  );
  await act(async () => {
    fireEvent.click(getByTestId('dapp-result'));
    await Promise.resolve();
    await Promise.resolve();
    jest.runAllTimers();
  });
  unmount();
}

describe('UniversalSearchDappItem', () => {
  beforeEach(() => {
    jest.useFakeTimers();
    jest.clearAllMocks();
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  it.each([
    'baidu.com',
    'www.baidu.com',
    'https://baidu.com',
    'https://www.baidu.com',
    'googl.com',
    'safe.global',
    'http://baidu.com/path?x=1&y=2#top',
    'baidu',
    '百度',
    'baidu 是什么',
    'how to use baidu',
    'btc price',
    'a.b',
    'node.js',
    'localhost',
    'localhost:3000',
    '127.0.0.1:8080',
    '6.6.6.6',
    '@#$%',
    'abcd1234喊腻😂',
    '比'.repeat(300),
  ])(
    'opens a Google results page for the search item with input %p',
    async (input) => {
      await pressItem(buildGoogleSearchItem(input), () => input);

      const expectedUrl = `https://www.google.com/search?q=${encodeURIComponent(
        input,
      )}`;
      expect(mockHandleWebSite).toHaveBeenCalledTimes(1);
      expect(mockHandleWebSite).toHaveBeenCalledWith({
        dApp: undefined,
        webSite: { title: 'Google', url: expectedUrl },
        enterMethod: EEnterMethod.search,
      });
      // The browser validates the URL again before opening it; a search URL
      // must survive that step unchanged instead of becoming the typed site.
      expect(uriUtils.validateUrl(expectedUrl)).toBe(expectedUrl);
    },
  );

  it('uses the latest input when it changed after results were built', async () => {
    await pressItem(buildGoogleSearchItem('baidu'), () => 'baidu.com');

    expect(mockHandleWebSite).toHaveBeenCalledWith(
      expect.objectContaining({
        webSite: {
          title: 'Google',
          url: 'https://www.google.com/search?q=baidu.com',
        },
      }),
    );
  });

  it('searches the web for the text in the field at the press, not a later edit', async () => {
    const getSearchInput = jest
      .fn<string, []>()
      .mockReturnValue(TEST_MNEMONIC)
      .mockReturnValueOnce('uniswap fees');

    await pressItem(buildGoogleSearchItem('uniswap'), getSearchInput);

    expect(getSearchInput).toHaveBeenCalledTimes(1);
    expect(mockIsWalletSecretSearchInput).toHaveBeenCalledWith('uniswap fees');
    expect(mockUniversalSearchClick).toHaveBeenCalledWith(
      expect.objectContaining({ searchText: 'uniswap fees' }),
    );
    expect(mockHandleWebSite).toHaveBeenCalledWith(
      expect.objectContaining({
        webSite: {
          title: 'Google',
          url: uriUtils.buildGoogleSearchUrl('uniswap fees'),
        },
      }),
    );
    expect(mockAddIntoRecentSearchList).toHaveBeenCalledWith(
      expect.objectContaining({
        extra: expect.objectContaining({ searchQuery: 'uniswap fees' }),
      }),
    );
  });

  it('does nothing when the web search text is a wallet credential', async () => {
    await pressItem(buildGoogleSearchItem('abandon'), () => TEST_MNEMONIC);

    expect(mockIsWalletSecretSearchInput).toHaveBeenCalledWith(TEST_MNEMONIC);
    expect(mockUniversalSearchClick).not.toHaveBeenCalled();
    expect(mockHandleWebSite).not.toHaveBeenCalled();
    expect(mockAddIntoRecentSearchList).not.toHaveBeenCalled();
  });

  it('still opens the dApp itself for a regular dApp result', async () => {
    const baiduItem: IUniversalSearchDapp = {
      type: EUniversalSearchType.Dapp,
      payload: {
        dappId: 'baidu',
        name: 'Baidu',
        url: 'https://baidu.com',
        logo: '',
        description: '',
        networkIds: [],
        tags: [],
      },
    };
    await pressItem(baiduItem, () => 'baidu');

    expect(mockHandleWebSite).toHaveBeenCalledWith({
      dApp: baiduItem.payload,
      webSite: undefined,
      enterMethod: EEnterMethod.search,
    });
  });

  it.each([
    [
      'a typed address',
      'https://example.com/reset?token=test',
      buildTypedAddressItem(),
      { itemId: '' },
    ],
    [
      'an address typed without a protocol',
      'example.com/reset?token=test',
      buildTypedAddressItem(),
      { itemId: '' },
    ],
    [
      'a typed address whose ID repeats it',
      'example.com/reset?token=test',
      buildTypedAddressItem('exact-url:https://example.com/reset?token=test'),
      { itemId: '' },
    ],
    [
      'the web search row',
      'reset token',
      buildGoogleSearchItem('reset token'),
      { itemId: SEARCH_ITEM_ID },
    ],
    [
      'a listed dApp',
      'uni',
      dappItem,
      { itemId: 'uniswap', itemTitle: 'Uniswap' },
    ],
  ])('logs the click on %s', async (_, input, item, loggedItem) => {
    await pressItem(item, () => input);

    expect(getLoggedClick()).toEqual([
      { source: EUniversalSearchSource.Browser, type: 'dApps', ...loggedItem },
    ]);
  });

  it('opens a dApp row without the check', async () => {
    await pressItem(dappItem, () => 'uniswap');

    expect(mockIsWalletSecretSearchInput).not.toHaveBeenCalled();
    expect(mockAddIntoRecentSearchList).toHaveBeenCalledTimes(1);
  });
});

describe('UniversalSearchDappItem web search of 32-byte hex', () => {
  // secp256k1 private key 1: public, and the shape of a transaction hash.
  const HEX = `0x${'0'.repeat(63)}1`;
  // Runs the press and both delayed steps, as far as they go by now.
  const settle = () =>
    act(async () => {
      await Promise.resolve();
      await Promise.resolve();
      jest.runAllTimers();
    });
  // Presses the row of `text`. The field holds another key by then.
  const press = async (text: string) => {
    const { getByTestId } = render(
      <UniversalSearchDappItem
        item={buildGoogleSearchItem(text)}
        getSearchInput={() => `0x${'0'.repeat(63)}2`}
        source={EUniversalSearchSource.Unknown}
        hex64WebSearchText={text}
      />,
    );
    fireEvent.click(getByTestId('dapp-result'));
    await settle();
  };
  const answer = async (flag?: string) => {
    mockShowDialog.mock.lastCall?.[0].onClose({ flag });
    await settle();
  };
  const expectNothingDone = () => {
    expect(mockUniversalSearchClick).not.toHaveBeenCalled();
    expect(mockHandleWebSite).not.toHaveBeenCalled();
    expect(mockOpenUrlExternal).not.toHaveBeenCalled();
    expect(mockOpenUrlInSystemBrowser).not.toHaveBeenCalled();
    expect(mockAddIntoRecentSearchList).not.toHaveBeenCalled();
  };

  beforeEach(() => {
    jest.useFakeTimers();
    jest.clearAllMocks();
    // The credential check withholds every text of these cases.
    mockIsWalletSecretSearchInput.mockImplementation(async () => true);
  });

  afterEach(() => {
    cleanup();
    jest.useRealTimers();
    mockIsWalletSecretSearchInput.mockImplementation(
      async (input: string) => input === TEST_MNEMONIC,
    );
  });

  it.each([HEX, HEX.slice(2), `0X${'A'.repeat(64)}`])(
    'shows the text of the row, asks, searches for %s and keeps nothing',
    async (text) => {
      await press(text);
      expect(mockShowDialog).toHaveBeenCalledTimes(1);
      expect(
        render(mockShowDialog.mock.calls[0][0].renderContent).container
          .textContent,
      ).toBe(text);
      expectNothingDone();

      await answer('confirm');
      expect(mockHandleWebSite.mock.calls).toEqual([
        [
          {
            dApp: undefined,
            webSite: {
              title: 'Google',
              url: uriUtils.buildGoogleSearchUrl(text),
            },
            enterMethod: EEnterMethod.search,
          },
        ],
      ]);
      expect(mockAddIntoRecentSearchList).not.toHaveBeenCalled();
      // What the click writes: the row's kind, without the text or the title.
      expect(getLoggedClick()).toEqual([
        {
          source: EUniversalSearchSource.Unknown,
          type: 'dApps',
          itemId: SEARCH_ITEM_ID,
        },
      ]);
    },
  );

  it.each(['cancel', undefined])(
    'does nothing when the dialog closes with %s',
    async (flag) => {
      await press(HEX);
      await answer(flag);
      expectNothingDone();
    },
  );

  it('opens one dialog for two quick presses, and a new one after the answer', async () => {
    await press(HEX);
    fireEvent.click(screen.getByTestId('dapp-result'));
    await settle();
    expect(mockShowDialog).toHaveBeenCalledTimes(1);

    await answer('cancel');
    fireEvent.click(screen.getByTestId('dapp-result'));
    await settle();
    expect(mockShowDialog).toHaveBeenCalledTimes(2);
    expectNothingDone();
  });

  it('takes no Continue in the first half second, where a double click can land', async () => {
    await press(HEX);
    const { onOpen, onConfirm } = mockShowDialog.mock.calls[0][0];
    const preventClose = jest.fn();
    onConfirm({ preventClose });
    onOpen();
    jest.advanceTimersByTime(499);
    onConfirm({ preventClose });
    expect(preventClose).toHaveBeenCalledTimes(2);

    jest.advanceTimersByTime(1);
    onConfirm({ preventClose });
    expect(preventClose).toHaveBeenCalledTimes(2);
  });

  describe('on web, where Safari opens a tab only shortly after a press', () => {
    let replaced: { restore: () => void };
    // The dialog as it is once Continue takes a press.
    const openDialog = async () => {
      await press(HEX);
      const dialog = mockShowDialog.mock.calls[0][0];
      dialog.onOpen();
      jest.advanceTimersByTime(500);
      return dialog;
    };
    const preventClose = jest.fn();

    beforeEach(() => {
      replaced = jest.replaceProperty(platformEnv, 'isWeb', true);
    });

    afterEach(() => {
      replaced.restore();
    });

    it('searches from the press on Continue, before the dialog has closed', async () => {
      const dialog = await openDialog();
      expectNothingDone();

      dialog.onConfirm({ preventClose });
      await settle();
      expect(mockHandleWebSite).toHaveBeenCalledTimes(1);
      expect(mockHandleWebSite.mock.calls[0][0]).toMatchObject({
        webSite: { url: uriUtils.buildGoogleSearchUrl(HEX) },
      });
    });

    it('opens one search for two quick presses on Continue', async () => {
      const dialog = await openDialog();
      dialog.onConfirm({ preventClose });
      dialog.onCloseStart();
      dialog.onConfirm({ preventClose });
      await settle();
      expect(mockHandleWebSite).toHaveBeenCalledTimes(1);

      await answer('confirm');
      expect(mockHandleWebSite).toHaveBeenCalledTimes(1);
      expect(preventClose).not.toHaveBeenCalled();
    });

    it('takes no Continue while the dialog closes after a Cancel', async () => {
      const dialog = await openDialog();
      dialog.onCloseStart();
      dialog.onConfirm({ preventClose });
      await settle();
      expectNothingDone();

      await answer('cancel');
      expectNothingDone();
    });
  });

  it.each([
    ['desktop', 'isDesktop', mockOpenUrlExternal],
    ['mobile', 'isNative', mockOpenUrlInSystemBrowser],
  ] as const)(
    'opens it in the system browser on %s, not in the in-app browser',
    async (_, platform, open) => {
      const replaced = jest.replaceProperty(platformEnv, platform, true);
      await press(HEX);
      await answer('confirm');
      replaced.restore();

      expect(open.mock.calls).toEqual([[uriUtils.buildGoogleSearchUrl(HEX)]]);
      expect(mockHandleWebSite).not.toHaveBeenCalled();
      expect(mockAddIntoRecentSearchList).not.toHaveBeenCalled();
    },
  );

  it('ends the error of a failed open on mobile, which holds the address', async () => {
    const replaced = jest.replaceProperty(platformEnv, 'isNative', true);
    let handled: jest.SpyInstance | undefined;
    mockOpenUrlInSystemBrowser.mockImplementationOnce((url) => {
      const opened = Promise.reject(new OneKeyLocalError(`no app for ${url}`));
      handled = jest.spyOn(opened, 'catch');
      return opened;
    });
    await press(HEX);
    await answer('confirm');
    replaced.restore();

    expect(handled).toHaveBeenCalledTimes(1);
  });

  it.each([`${HEX} note`, `key=${HEX}`, TEST_MNEMONIC])(
    'never asks for %s, and does nothing',
    async (text) => {
      await press(text);
      expect(mockShowDialog).not.toHaveBeenCalled();
      expectNothingDone();
    },
  );

  it('never asks for the web search row of other text', async () => {
    mockIsWalletSecretSearchInput.mockImplementation(async () => false);
    await pressItem(buildGoogleSearchItem('btc price'), () => 'btc price');
    expect(mockShowDialog).not.toHaveBeenCalled();
    expect(mockHandleWebSite).toHaveBeenCalledTimes(1);
  });
});
