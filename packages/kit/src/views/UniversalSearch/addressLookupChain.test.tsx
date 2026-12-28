/** @jest-environment jsdom */

import { TextDecoder, TextEncoder } from 'util';

import { act, fireEvent, render, screen } from '@testing-library/react';

import ServiceDiscovery from '@onekeyhq/kit-bg/src/services/ServiceDiscovery';
import ServiceMarket from '@onekeyhq/kit-bg/src/services/ServiceMarket';
import ServiceMarketV2 from '@onekeyhq/kit-bg/src/services/ServiceMarketV2';
import ServiceUniversalSearch from '@onekeyhq/kit-bg/src/services/ServiceUniversalSearch';
import ServiceValidator from '@onekeyhq/kit-bg/src/services/ServiceValidator';
import { vaultFactory } from '@onekeyhq/kit-bg/src/vaults/factory';
import { getPresetNetworks } from '@onekeyhq/shared/src/config/presetNetworks';
import { OneKeyLocalError } from '@onekeyhq/shared/src/errors';
import { BaseScene } from '@onekeyhq/shared/src/logger/base/baseScene';
import requestHelper from '@onekeyhq/shared/src/request/requestHelper';
import { isHex64KeyFormat } from '@onekeyhq/shared/src/utils/privateKeyFormatUtils';
import {
  EUniversalSearchSource,
  EUniversalSearchType,
  type IUniversalSearchAddress,
} from '@onekeyhq/shared/types/search';

import { UniversalSearchAddressItem } from './components/SearchResultItems/UniversalSearchAddressItem';

/*
From the typed text to the opened row, with the app's own code in every step:
the search services, the address checks of the chains, the row, the navigation
and the log. Stand-ins: the data on the device, the screen, and the browser's
network, which refuses and records every request.

yarn jest packages/kit/src/views/UniversalSearch/addressLookupChain.test.tsx
*/

jest.setTimeout(60_000);

// Public contracts: LayerZero USDC on Aptos, a value over the Starknet field,
// and the ETH token on Starknet, a value inside it.
const APTOS_USDC =
  'f22bede237a07e121b56d91a491eb7bcdfd1f5907926a9e58338f964a01b17fa';
const STARKNET_ETH =
  '049d36570d4e46f48e99674bd3fcc84644ddd6b96f7c741b1562b82f9e004dc7';
const EVM_ADDRESS = '0x5618207d27d78f09f61a5d92190d58c453feb4b7';
const spellings = (hex: string) => [`0x${hex}`, hex, `0X${hex.toUpperCase()}`];

type INavigationAction = { payload?: { params?: { address?: string } } };
const mockNetworks = getPresetNetworks();
const mockServiceNetwork = {
  getAllNetworks: async () => ({ networks: mockNetworks }),
  getNetworkSafe: async ({ networkId }: { networkId: string }) =>
    mockNetworks.find((network) => network.id === networkId),
};
const mockKeepRecentSearch = jest.fn<void, [unknown]>();
const mockNavigate = jest.fn<void, [INavigationAction]>();

jest.mock('@onekeyhq/shared/src/background/backgroundDecorators', () => {
  const keep =
    () => (_target: unknown, _key: string, descriptor: PropertyDescriptor) =>
      descriptor;
  return {
    backgroundClass: () => (target: unknown) => target,
    backgroundMethod: keep,
    backgroundMethodForDev: keep,
  };
});
jest.mock('@onekeyhq/shared/src/utils/imageUtils', () => ({}));
jest.mock('@onekeyhq/kit-bg/src/endpoints', () => ({
  getEndpointInfo: async ({ name }: { name: string }) => ({
    name,
    endpoint: `https://${name}.test`,
  }),
}));
jest.mock('@onekeyhq/kit/src/background/instance/backgroundApiProxy', () => ({
  __esModule: true,
  default: {
    get serviceNetwork() {
      return mockServiceNetwork;
    },
  },
}));
jest.mock('react-intl', () => ({
  useIntl: () => ({ formatMessage: () => '' }),
}));
jest.mock('@onekeyhq/components', () => ({
  SizableText: () => null,
  XStack: () => null,
  navigateFromOverlayToTab: async () => undefined,
  rootNavigationRef: {
    current: {
      dispatch: (action: INavigationAction) => mockNavigate(action),
    },
  },
}));
jest.mock('@onekeyhq/kit/src/components/ListItem', () => {
  const ListItem = ({ onPress }: { onPress: () => void }) => (
    <button type="button" onClick={onPress}>
      row
    </button>
  );
  ListItem.Text = () => null;
  return { ListItem };
});
jest.mock('@onekeyhq/kit/src/components/AccountAvatar', () => ({}));
jest.mock('@onekeyhq/kit/src/components/NetworkAvatar', () => ({
  NetworkAvatar: () => null,
}));
jest.mock('@onekeyhq/kit/src/hooks/useAccountData', () => ({
  useAccountData: () => ({}),
}));
jest.mock('@onekeyhq/kit/src/hooks/useAllNetwork', () => ({
  useEnabledNetworksCompatibleWithWalletIdInAllNetworks: () => ({}),
}));
jest.mock('@onekeyhq/kit/src/hooks/useAppNavigation', () => ({
  __esModule: true,
  default: () => ({ pop: () => undefined }),
}));
jest.mock('@onekeyhq/kit/src/hooks/usePromiseResult', () => ({
  usePromiseResult: () => ({ result: [] }),
}));
jest.mock(
  '@onekeyhq/kit/src/states/jotai/contexts/accountSelector/actions',
  () => ({ useAccountSelectorActions: () => ({}) }),
);
jest.mock('@onekeyhq/kit/src/states/jotai/contexts/universalSearch', () => ({
  useUniversalSearchActions: () => ({
    current: {
      addIntoRecentSearchList: (item: unknown) => mockKeepRecentSearch(item),
    },
  }),
}));
jest.mock(
  '../AccountManagerStacks/pages/AccountSelectorStack/WalletDetails/AccountAddress',
  () => ({}),
);
jest.mock(
  '../AccountManagerStacks/pages/AccountSelectorStack/WalletDetails/AccountValue',
  () => ({}),
);

const requests: string[] = [];
class RefusedRequest {
  upload = {};

  line = '';

  onerror?: () => void;

  open(method: string, url: string) {
    this.line = `${method} ${url}`;
  }

  setRequestHeader() {}

  addEventListener() {}

  send(body?: string) {
    requests.push(`${this.line} ${body ?? ''}`);
    setTimeout(() => this.onerror?.(), 0);
  }
}

const writeLog = jest
  .spyOn(BaseScene.prototype, '_emitLog')
  .mockImplementation(() => undefined);
const getLog = () =>
  JSON.stringify(writeLog.mock.calls.map(([name, args]) => [name, args]));

function makeService() {
  const backgroundApi: Record<string, unknown> = {
    serviceNetwork: mockServiceNetwork,
    // Nothing on the device matches.
    serviceAccount: {
      getAllIndexedAccounts: async () => ({ indexedAccounts: [] }),
      getAllAccounts: async () => ({ accounts: [] }),
      getAccountNameFromAddress: async () => [],
    },
  };
  backgroundApi.serviceDiscovery = new ServiceDiscovery({ backgroundApi });
  backgroundApi.serviceMarket = new ServiceMarket({ backgroundApi });
  backgroundApi.serviceMarketV2 = new ServiceMarketV2({ backgroundApi });
  backgroundApi.serviceValidator = new ServiceValidator({ backgroundApi });
  vaultFactory.setBackgroundApi(backgroundApi as never);
  return new ServiceUniversalSearch({ backgroundApi });
}

// Presses the row and tells what that opened and kept.
async function openRow(item: IUniversalSearchAddress) {
  jest.clearAllMocks();
  jest.useFakeTimers();
  const { unmount } = render(
    <UniversalSearchAddressItem
      item={item}
      getSearchInput={() => item.payload.addressInfo?.displayAddress ?? ''}
      source={EUniversalSearchSource.Wallet}
    />,
  );
  fireEvent.click(screen.getByRole('button'));
  await act(() => jest.advanceTimersByTimeAsync(500));
  unmount();
  jest.useRealTimers();
  return {
    openedAddress: mockNavigate.mock.lastCall?.[0].payload?.params?.address,
    recentSearches: mockKeepRecentSearch.mock.calls.length,
  };
}

describe('32-byte hex, from the search field to the opened account', () => {
  const service = makeService();
  const type = async (input: string) => {
    await service.universalSearch({
      input,
      searchTypes: Object.values(EUniversalSearchType),
    });
    await service.universalSearchOfHelpCenter({ input }).catch(() => undefined);
  };

  beforeAll(() => {
    Object.assign(globalThis, {
      TextDecoder,
      TextEncoder,
      XMLHttpRequest: RefusedRequest,
      // The jest setup leaves a real one in place.
      fetch: async (url: unknown) => {
        requests.push(`fetch ${String(url)}`);
        throw new OneKeyLocalError('no network');
      },
    });
    requestHelper.overrideMethods({
      checkIsOneKeyDomain: async () => true,
      getDevSettingsPersistAtom: async () => ({ enabled: false }) as never,
      getSettingsPersistAtom: async () => ({}) as never,
      getSettingsValuePersistAtom: async () => ({}) as never,
      getIpTableConfig: async () => null,
    });
    jest.spyOn(console, 'log').mockImplementation(() => undefined);
    jest.spyOn(console, 'error').mockImplementation(() => undefined);
  });

  beforeEach(() => {
    requests.length = 0;
    jest.clearAllMocks();
  });

  it('sends nothing while it is typed', async () => {
    for (const text of [APTOS_USDC, STARKNET_ETH].flatMap(spellings)) {
      await type(text);
    }
    expect(requests).toEqual([]);

    // Any other text is sent, by each of these searches.
    await type(EVM_ADDRESS);
    expect(requests.length).toBeGreaterThanOrEqual(6);
    requests.forEach((request) => expect(request).toContain(EVM_ADDRESS));
  });

  it('sends nothing on a "Look up by address" press, and an opened row leaves the address out of the log and the recent searches', async () => {
    const four = ['aptos', 'near', 'sui', 'bfc'];
    for (const [hex, impls] of [
      [APTOS_USDC, four],
      [STARKNET_ETH, [...four, 'starknet']],
    ] as const) {
      for (const input of spellings(hex)) {
        jest.clearAllMocks();
        const { items } = await service.searchUrlAccount({
          input,
          isHex64AddressLookup: true,
        });
        expect(requests).toEqual([]);
        expect(getLog().toLowerCase()).not.toContain(hex);
        expect(items).toMatchObject(
          impls.map((impl) => ({ payload: { network: { impl } } })),
        );

        for (const item of items as IUniversalSearchAddress[]) {
          const address = item.payload.addressInfo?.displayAddress ?? '';
          // Whatever the chain made of it, it is still 32-byte hex.
          expect(isHex64KeyFormat(address)).toBe(true);
          expect(await openRow(item)).toEqual({
            openedAddress: address,
            recentSearches: 0,
          });
          expect(getLog()).toContain('pushRoute');
          expect(getLog().toLowerCase()).not.toContain(hex);
        }
      }
    }
  });

  it('keeps an opened address of another format in both', async () => {
    const item = {
      type: EUniversalSearchType.Address,
      payload: {
        network: mockNetworks.find((network) => network.id === 'evm--1'),
        addressInfo: { displayAddress: EVM_ADDRESS },
      },
    } as unknown as IUniversalSearchAddress;
    expect(await openRow(item)).toEqual({
      openedAddress: EVM_ADDRESS,
      recentSearches: 1,
    });
    expect(getLog()).toContain(EVM_ADDRESS);
  });
});
