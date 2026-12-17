/** @jest-environment jsdom */

import { act, renderHook } from '@testing-library/react';

import { ESwapTabSwitchType } from '@onekeyhq/shared/types/swap/types';

import { useSwapRecipientAddressInfo } from './useSwapAccount';

const NETWORK = 'evm--1';
const OWN = '0xaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa';
const EXTERNAL = '0xbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb';

type IAccountName = { walletName: string; accountName: string };
type ILookup = {
  address: string;
  resolve: (names: IAccountName[]) => void;
  reject: (error: Error) => void;
};

let mockRecipient: { address?: string; networkId?: string } = {};
let mockLookups: ILookup[] = [];

jest.mock('@onekeyhq/components', () => ({
  __esModule: true,
  getCurrentVisibilityState: () => true,
  onVisibilityStateChange: () => () => {},
  useDeferredPromise: jest.requireActual(
    '../../../../../components/src/hooks/useDeferredPromise',
  ).useDeferredPromise,
  useNetInfo: () => ({
    isInternetReachable: true,
    isRawInternetReachable: true,
  }),
}));
jest.mock('@onekeyhq/kit-bg/src/states/jotai/atoms', () => ({
  useSettingsAtom: () => [{}, jest.fn()],
}));
jest.mock('../../../states/jotai/contexts/accountSelector', () => ({
  useActiveAccount: () => ({ activeAccount: { ready: true } }),
}));
jest.mock('../../../states/jotai/contexts/accountSelector/actions', () => ({
  useAccountSelectorActions: jest.fn(),
}));
jest.mock('../../../background/instance/backgroundApiProxy', () => ({
  __esModule: true,
  default: {
    serviceAccount: {
      getNetworkAccount: () => Promise.resolve(undefined),
      getAccountNameFromAddress: ({ address }: { address: string }) =>
        new Promise((resolve, reject) => {
          mockLookups.push({ address, resolve, reject });
        }),
    },
    serviceNetwork: {
      getGlobalDeriveTypeOfNetwork: () => Promise.resolve('default'),
    },
  },
}));
jest.mock('../../../states/jotai/contexts/swap', () => ({
  useSwapSelectFromTokenAtom: () => [{ networkId: 'evm--1' }],
  useSwapSelectToTokenAtom: () => [{ networkId: 'evm--1' }],
  useSwapSelectTokenNetworkAtom: () => [{}],
  useSwapTypeSwitchAtom: () => [ESwapTabSwitchType.TWAP],
  useSwapProDirectionAtom: () => ['buy'],
  useSwapProSelectTokenAtom: () => [undefined],
  useSwapProUseSelectBuyTokenAtom: () => [undefined],
  useSwapProSellToTokenAtom: () => [undefined],
  useSwapStockFromAccountRefreshAtom: () => [undefined],
  useSwapToAnotherAccountSwitch: () => [true, jest.fn()],
  useSwapToAnotherAccountAddressAtom: () => [mockRecipient, jest.fn()],
}));
jest.mock('../../../hooks/useRouteIsFocused', () => ({
  useRouteIsFocused: () => true,
  useRouteIsFocusedWhenEnabled: () => true,
}));
jest.mock('../../../hooks/useListenTabFocusState', () => ({
  __esModule: true,
  default: jest.fn(),
}));
jest.mock(
  '../../Market/MarketDetailV2/components/SwapPanel/hooks/useTradeType',
  () => ({ ESwapDirection: { BUY: 'buy', SELL: 'sell' } }),
);

async function settle(run?: () => void) {
  await act(async () => {
    run?.();
    await new Promise((resolve) => {
      setTimeout(resolve, 20);
    });
  });
}

function answer(address: string, names: IAccountName[]) {
  return settle(() =>
    mockLookups
      .filter((lookup) => lookup.address === address)
      .forEach((lookup) => lookup.resolve(names)),
  );
}

describe('useSwapRecipientAddressInfo', () => {
  const ownName = { walletName: 'Wallet', accountName: 'Account #1' };

  async function renderWithOwnRecipient() {
    mockRecipient = { address: OWN, networkId: NETWORK };
    const hook = renderHook(() => useSwapRecipientAddressInfo(true));
    await settle();
    return hook;
  }

  beforeEach(() => {
    mockLookups = [];
  });

  it('does not call an own account external while its name is looked up', async () => {
    const { result } = await renderWithOwnRecipient();
    expect(result.current).toMatchObject({
      showAddress: '0xaaaa...aaaaaa',
      accountInfo: undefined,
      isExtAccount: false,
    });

    await answer(OWN, [ownName]);
    expect(result.current).toMatchObject({
      accountInfo: ownName,
      isExtAccount: false,
    });
  });

  it('shows the bare address when the lookup fails', async () => {
    const { result } = await renderWithOwnRecipient();
    await settle(() =>
      mockLookups.forEach((lookup) => lookup.reject(new Error('Locked'))),
    );
    expect(result.current).toMatchObject({
      showAddress: '0xaaaa...aaaaaa',
      accountInfo: undefined,
      isExtAccount: false,
    });
  });

  it('never shows the previous name on a new recipient', async () => {
    const { result, rerender } = await renderWithOwnRecipient();
    await answer(OWN, [ownName]);

    mockRecipient = { address: EXTERNAL, networkId: NETWORK };
    rerender();
    const pending = {
      showAddress: '0xbbbb...bbbbbb',
      accountInfo: undefined,
      isExtAccount: false,
    };
    expect(result.current).toMatchObject(pending);
    await settle();
    expect(result.current).toMatchObject(pending);

    await answer(EXTERNAL, []);
    expect(result.current).toMatchObject({ ...pending, isExtAccount: true });
  });
});
