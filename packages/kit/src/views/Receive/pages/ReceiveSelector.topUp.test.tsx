/** @jest-environment jsdom */

import type { ReactNode } from 'react';

import { act, fireEvent, render, screen } from '@testing-library/react';

import { EModalReceiveRoutes } from '@onekeyhq/shared/src/routes';

import { ReceiveTestIDs } from '../testIDs';

import ReceiveSelector from './ReceiveSelector';

type IBoxProps = {
  children?: ReactNode;
  testID?: string;
  onPress?: () => void;
};
type ITriggerProps = {
  renderTrigger: (props: { onPress: () => void }) => ReactNode;
};

let mockRouteParams: Record<string, unknown> = {};
const mockPush = jest.fn<void, [string, Record<string, unknown>]>();
const mockNavigation = { push: mockPush };
const mockOnSwapBroadcast = jest.fn();

jest.mock('@react-navigation/core', () => ({
  useRoute: () => ({ params: mockRouteParams }),
}));
jest.mock('react-intl', () => ({
  useIntl: () => ({
    formatMessage: ({ id }: { id: string }, values?: object) =>
      values ? `${id} ${JSON.stringify(values)}` : id,
  }),
}));
jest.mock('react-native', () => ({ StyleSheet: { hairlineWidth: 1 } }));
jest.mock('@onekeyhq/components', () => {
  const Box = ({ children }: IBoxProps) => <div>{children}</div>;
  return {
    Icon: () => null,
    Image: () => null,
    Page: Object.assign(Box, { Header: () => null, Body: Box }),
    SizableText: Box,
    Spinner: () => null,
    Toast: { error: jest.fn() },
    XStack: Box,
    YStack: Box,
  };
});
jest.mock('../../../components/ListItem', () => ({
  ListItem: Object.assign(
    ({ children, testID, onPress }: IBoxProps) => (
      <button type="button" data-testid={testID} onClick={onPress}>
        {children}
      </button>
    ),
    { Text: ({ primary }: { primary?: ReactNode }) => <span>{primary}</span> },
  ),
}));
jest.mock('../../../background/instance/backgroundApiProxy', () => ({
  __esModule: true,
  default: {},
}));
jest.mock('../../../components/AccountSelector', () => ({
  AccountSelectorProviderMirror: ({ children }: IBoxProps) => children,
}));
jest.mock(
  '../../Home/components/HomeTokenListProvider/HomeTokenListProviderMirror',
  () => ({
    HomeTokenListProviderMirror: ({ children }: IBoxProps) => children,
  }),
);
jest.mock('../../Home/components/WalletActions/WalletActionBuy', () => ({
  WalletActionBuy: () => null,
}));
jest.mock('../../Home/components/WalletActions/WalletActionReceive', () => ({
  WalletActionReceive: ({ renderTrigger }: ITriggerProps) =>
    renderTrigger({ onPress: () => undefined }),
}));
jest.mock('../../FiatCrypto/utils/openFiatCryptoOrHeadless', () => ({
  tryOpenHeadlessBuy: jest.fn(),
}));
jest.mock(
  '../../../components/LocalSecretEnvelopeRecovery/walletLocalSecretEnvelopeGuard',
  () => ({ blockIfWalletLocalSecretEnvelopeUnavailable: async () => false }),
);
jest.mock('../../../components/ReviewControl', () => ({
  useReviewControl: () => false,
}));
jest.mock('../../../hooks/useAppNavigation', () => ({
  __esModule: true,
  default: () => mockNavigation,
}));
jest.mock('../../../hooks/useExchangeAppDetection', () => ({
  useExchangeAppDetection: () => ({ sortedExchanges: [] }),
}));
jest.mock('../../../hooks/usePromiseResult', () => ({
  usePromiseResult: () => ({ result: undefined }),
}));
jest.mock('../../../states/jotai/contexts/accountSelector', () => ({
  useActiveAccount: () => ({ activeAccount: {} }),
}));
jest.mock('../hooks/useReceiveStockTopUpSwap', () => ({
  useReceiveStockTopUpSwap: () => ({
    isLoading: false,
    onPress: jest.fn(),
    onSwapBroadcast: mockOnSwapBroadcast,
  }),
}));
jest.mock('../utils/receiveNetworkSwitchUtils', () => ({}));
jest.mock('@onekeyhq/shared/src/utils/openUrlUtils', () => ({
  __esModule: true,
  default: {},
}));

const openSwap = jest.fn();
const topUp = {
  networkId: 'evm--42161',
  accountId: 'account-a',
  walletId: 'hd-1',
  indexedAccountId: 'indexed-a',
  token: { symbol: 'USDC', address: '0xusdc', decimals: 6, isNative: false },
  amount: '0.00081',
  openSwap,
  showDoneButton: true,
};

beforeEach(() => {
  jest.clearAllMocks();
  mockRouteParams = topUp;
});

it('takes the amount that is short on to the address page', async () => {
  render(<ReceiveSelector />);
  await act(async () => {
    fireEvent.click(screen.getByTestId(ReceiveTestIDs.ReceiveFromWalletOption));
  });
  expect(mockPush).toHaveBeenCalledTimes(1);
  expect(mockPush).toHaveBeenCalledWith(
    EModalReceiveRoutes.ReceiveToken,
    expect.objectContaining({
      networkId: 'evm--42161',
      accountId: 'account-a',
      token: topUp.token,
      amount: '0.00081',
      showDoneButton: true,
    }),
  );
});

it("runs the opener's own swap into the coin", () => {
  render(<ReceiveSelector />);
  const option = screen.getByTestId(ReceiveTestIDs.StockTopUpSwapOption);
  expect(option.textContent).toContain('{"token":"USDC"}');
  fireEvent.click(option);
  expect(openSwap).toHaveBeenCalledWith({
    onSwapBroadcast: mockOnSwapBroadcast,
  });
});
