/** @jest-environment jsdom */

import type { PropsWithChildren, ReactElement } from 'react';

import { act, fireEvent, render, screen } from '@testing-library/react';

import { ETranslations } from '@onekeyhq/shared/src/locale';
import { EModalReceiveRoutes } from '@onekeyhq/shared/src/routes';
import { EKeylessSunsetPhase } from '@onekeyhq/shared/types/setting';

import { ReceiveTestIDs } from '../testIDs';

import ReceiveSelector from './ReceiveSelector';

const { Active, RecoveryOnly, Retired } = EKeylessSunsetPhase;
const token = { networkId: 'evm--1', symbol: 'ETH', address: '', decimals: 18 };
const keyless = { accountId: 'hd-keyless-1--evm', walletId: 'hd-keyless-1' };
const ordinary = { accountId: 'hd-1--evm', walletId: 'hd-1' };
let mockPhase = Active;
let mockHome = ordinary;
let mockParams: { walletId?: string; accountId?: string; token?: typeof token };
const mockToast = jest.fn<void, unknown[]>();
const mockGenericBuy = jest.fn();
const mockGenericReceive = jest.fn();
const mockBackup = jest.fn(async () => false);
const mockPush = jest.fn();
const mockPushModal = jest.fn();
const mockOpenUrl = jest.fn<void, [string]>();
const mockWidget = jest.fn(async () => ({
  url: 'https://example.com/buy',
  build: true,
}));
const mockAssets = jest.fn(async () => ['ETH']);
const mockAddress = jest.fn(async () => 'destination');
const mockPreOrder = jest.fn(async () => ({
  withdrawWalletAddress: 'destination',
  redirectUrl: 'https://example.com/deposit',
}));
const mockResolve = jest.fn(
  async (input: { accountId: string }) => input.accountId,
);
type ITrigger = {
  renderTrigger: (actions: {
    onPress: () => void;
    disabled: boolean;
  }) => ReactElement;
};

jest.mock('react-native', () => ({ StyleSheet: { hairlineWidth: 1 } }));
jest.mock('react-intl', () => ({
  useIntl: () => ({ formatMessage: ({ id }: { id: string }) => id }),
}));
jest.mock('@react-navigation/core', () => ({
  useRoute: () => ({
    params: { ...mockParams, showSwapEntry: true, networkId: 'evm--1' },
  }),
}));
jest.mock('@onekeyhq/components', () => {
  const Box = ({ children }: PropsWithChildren) => <div>{children}</div>;
  return {
    Page: Object.assign(Box, { Header: () => null, Body: Box }),
    Stack: Box,
    XStack: Box,
    YStack: Box,
    SizableText: Box,
    Icon: () => null,
    Image: () => null,
    Toast: { error: jest.fn() },
  };
});
jest.mock('../../../components/ListItem', () => ({
  ListItem: Object.assign(
    ({
      children,
      onPress,
      disabled,
      testID,
    }: PropsWithChildren<{
      onPress: () => void;
      disabled?: boolean;
      testID?: string;
    }>) => (
      <button
        type="button"
        data-testid={testID}
        disabled={disabled}
        onClick={onPress}
      >
        {children}
      </button>
    ),
    { Text: ({ primary }: { primary: string }) => <span>{primary}</span> },
  ),
}));
jest.mock('../../../components/AccountSelector', () => ({
  AccountSelectorProviderMirror: ({ children }: PropsWithChildren) => children,
}));
jest.mock(
  '../../Home/components/HomeTokenListProvider/HomeTokenListProviderMirror',
  () => ({
    HomeTokenListProviderMirror: ({ children }: PropsWithChildren) => children,
  }),
);
jest.mock('../../Home/components/WalletActions/WalletActionBuy', () => ({
  WalletActionBuy: ({ renderTrigger }: ITrigger) =>
    renderTrigger({ onPress: mockGenericBuy, disabled: true }),
}));
jest.mock('../../Home/components/WalletActions/WalletActionReceive', () => ({
  WalletActionReceive: ({ renderTrigger }: ITrigger) =>
    renderTrigger({
      onPress: mockGenericReceive,
      disabled:
        mockPhase !== Active && mockParams.walletId === keyless.walletId,
    }),
}));
jest.mock('../../../components/ReviewControl', () => ({
  useReviewControl: () => true,
}));
jest.mock(
  '../../../components/LocalSecretEnvelopeRecovery/walletLocalSecretEnvelopeGuard',
  () => ({
    blockIfWalletLocalSecretEnvelopeUnavailable: async () => false,
  }),
);
jest.mock('../../../components/KeylessWallet/useKeylessSunset', () => ({
  useKeylessSunset: () => ({ isSunset: mockPhase !== Active }),
}));
jest.mock('../../../utils/botWalletDisabledToast', () => ({
  showBotWalletDisabledToast: (...args: unknown[]) => mockToast(...args),
}));
jest.mock('../../../hooks/useAppNavigation', () => ({
  __esModule: true,
  default: () => ({ push: mockPush, pushModal: mockPushModal }),
}));
jest.mock('../../../hooks/useExchangeAppDetection', () => ({
  useExchangeAppDetection: () => ({
    sortedExchanges: [
      { id: 'binance', name: 'Binance' },
      { id: 'okx', name: 'OKX' },
    ],
    isExchangeInstalled: () => true,
  }),
}));
jest.mock('../../../hooks/usePromiseResult', () => ({
  usePromiseResult: () => ({ result: true }),
}));
jest.mock('../../../states/jotai/contexts/accountSelector', () => ({
  useActiveAccount: () => ({
    activeAccount: {
      wallet: { id: mockHome.walletId },
      account: { id: mockHome.accountId },
      indexedAccount: { id: `${mockHome.walletId}--0` },
    },
  }),
}));
jest.mock('../../../background/instance/backgroundApiProxy', () => ({
  __esModule: true,
  default: {
    serviceSetting: {
      getEffectiveKeylessSunsetConfig: async () => ({ phase: mockPhase }),
    },
    serviceToken: {
      getBinanceSupportedAssets: () => mockAssets(),
      getDefaultDeriveTypeAccountId: (input: { accountId: string }) =>
        mockResolve(input),
      createBinancePreOrder: () => mockPreOrder(),
    },
    serviceAccount: {
      checkIsWalletNotBackedUp: () => mockBackup(),
      getAccountAddressForApi: () => mockAddress(),
    },
    serviceFiatCrypto: { generateWidgetUrl: () => mockWidget() },
  },
}));
jest.mock(
  '@onekeyhq/shared/src/modules3rdParty/onramper/canUseHeadless',
  () => ({ canUseHeadless: () => false }),
);
jest.mock('@onekeyhq/shared/src/logger/logger', () => ({
  defaultLogger: {
    transaction: { receive: { clickExchangeEntry: jest.fn() } },
  },
}));
jest.mock('@onekeyhq/shared/src/utils/openUrlUtils', () => ({
  openUrlExternal: (url: string) => mockOpenUrl(url),
  openFiatCryptoUrl: (url: string) => mockOpenUrl(url),
}));

beforeEach(() => {
  jest.clearAllMocks();
  mockPhase = Active;
  mockHome = ordinary;
  mockParams = { ...keyless, token };
});

async function press(element: HTMLElement) {
  await act(async () => {
    fireEvent.click(element);
  });
}

it.each([RecoveryOnly, Retired])(
  'blocks all inbound rows in %s but keeps Trade',
  async (phase) => {
    mockPhase = phase;
    render(<ReceiveSelector />);
    await press(screen.getByTestId(ReceiveTestIDs.BuyCryptoOption));
    await press(screen.getByTestId(ReceiveTestIDs.ReceiveFromWalletOption));
    await press(screen.getByText('Binance'));
    await press(screen.getByText('OKX'));
    expect(mockToast.mock.calls).toEqual([
      ['addMoney', 'keylessSunset'],
      ['receive', 'keylessSunset'],
      ['receive', 'keylessSunset'],
      ['receive', 'keylessSunset'],
    ]);
    expect(mockPush).not.toHaveBeenCalled();
    expect(mockBackup).not.toHaveBeenCalled();
    expect(mockAssets).not.toHaveBeenCalled();
    expect(mockPreOrder).not.toHaveBeenCalled();
    expect(mockOpenUrl).not.toHaveBeenCalled();
    expect(mockWidget).not.toHaveBeenCalled();
    await press(screen.getByText(ETranslations.global_trade));
    expect(mockPushModal).toHaveBeenCalledTimes(1);
  },
);

it('checks Home when a directly opened selector contains no destination IDs', async () => {
  mockPhase = RecoveryOnly;
  mockHome = keyless;
  mockParams = {};
  render(<ReceiveSelector />);
  await press(screen.getByTestId(ReceiveTestIDs.BuyCryptoOption));
  await press(screen.getByTestId(ReceiveTestIDs.ReceiveFromWalletOption));
  await press(screen.getByText('Binance'));
  expect(mockToast.mock.calls).toEqual([
    ['addMoney', 'keylessSunset'],
    ['receive', 'keylessSunset'],
    ['receive', 'keylessSunset'],
  ]);
  expect(mockAssets).not.toHaveBeenCalled();
  expect(mockGenericReceive).not.toHaveBeenCalled();
});

it('blocks the generic entries when only the route account identifies Keyless', async () => {
  mockPhase = Retired;
  mockParams = { accountId: keyless.accountId };
  render(<ReceiveSelector />);
  await press(screen.getByTestId(ReceiveTestIDs.BuyCryptoOption));
  await press(screen.getByTestId(ReceiveTestIDs.ReceiveFromWalletOption));
  expect(mockGenericBuy).not.toHaveBeenCalled();
  expect(mockGenericReceive).not.toHaveBeenCalled();
  expect(mockToast).toHaveBeenCalledTimes(2);
});

it.each([
  [Active, keyless],
  [Retired, ordinary],
] as const)(
  'allows token buy and receive in %s for %j',
  async (phase, account) => {
    mockPhase = phase;
    mockParams = { ...account, token };
    mockHome = keyless;
    render(<ReceiveSelector />);
    await press(screen.getByTestId(ReceiveTestIDs.BuyCryptoOption));
    await press(screen.getByTestId(ReceiveTestIDs.ReceiveFromWalletOption));
    expect(mockOpenUrl).toHaveBeenCalledWith('https://example.com/buy');
    expect(mockPush).toHaveBeenCalledWith(
      EModalReceiveRoutes.ReceiveToken,
      expect.objectContaining(account),
    );
    expect(mockToast).not.toHaveBeenCalled();
  },
);

it.each(['account resolution', 'address lookup', 'preorder', 'no change'])(
  'revalidates Binance actions across %s',
  async (step) => {
    render(<ReceiveSelector />);
    await press(screen.getByText('Binance'));
    const { onSelect } = mockPush.mock.calls[0][1] as {
      onSelect: (value: typeof token) => Promise<void>;
    };
    if (step === 'account resolution') {
      mockResolve.mockImplementationOnce(async (input) => {
        mockPhase = RecoveryOnly;
        return input.accountId;
      });
    }
    if (step === 'address lookup') {
      mockAddress.mockImplementationOnce(async () => {
        mockPhase = Retired;
        return 'destination';
      });
    }
    if (step === 'preorder') {
      mockPreOrder.mockImplementationOnce(async () => {
        mockPhase = Retired;
        return {
          withdrawWalletAddress: 'destination',
          redirectUrl: 'https://example.com/deposit',
        };
      });
    }
    await act(async () => onSelect(token));
    expect(mockPreOrder).toHaveBeenCalledTimes(
      ['preorder', 'no change'].includes(step) ? 1 : 0,
    );
    expect(mockOpenUrl).toHaveBeenCalledTimes(step === 'no change' ? 1 : 0);
    if (step !== 'no change')
      expect(mockToast).toHaveBeenCalledWith('receive', 'keylessSunset');
  },
);

it('does not resolve a new account from a token picker left open across sunset', async () => {
  render(<ReceiveSelector />);
  await press(screen.getByText('Binance'));
  const { onSelect } = mockPush.mock.calls[0][1] as {
    onSelect: (value: typeof token) => Promise<void>;
  };
  mockPhase = Retired;
  await act(async () => onSelect(token));
  expect(mockToast).toHaveBeenCalledWith('receive', 'keylessSunset');
  expect(mockResolve).not.toHaveBeenCalled();
  expect(mockPreOrder).not.toHaveBeenCalled();
});
