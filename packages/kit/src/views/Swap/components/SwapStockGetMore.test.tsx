/** @jest-environment jsdom */

import type { ReactNode } from 'react';

import { act, fireEvent, render } from '@testing-library/react';
import { IntlProvider } from 'react-intl';

import enCatalog from '@onekeyhq/shared/src/locale/json/en_US.json';
import zhCatalog from '@onekeyhq/shared/src/locale/json/zh_CN.json';
import platformEnv from '@onekeyhq/shared/src/platformEnv';
import { EModalRoutes, EModalSwapRoutes } from '@onekeyhq/shared/src/routes';

import { SwapStockGetMore } from './SwapStockGetMore';

const mockPushModal = jest.fn();
const mockClosePopover = jest.fn<Promise<void>, []>();
const mockDiscover = jest.fn<Promise<undefined>, [unknown]>();
const mockIntlError = jest.fn<void, [unknown]>();
const enMessages: Record<string, string> = enCatalog;
const zhMessages: Record<string, string> = zhCatalog;

jest.mock('@onekeyhq/shared/src/platformEnv', () => ({
  __esModule: true,
  default: { isNative: true },
}));
jest.mock('@onekeyhq/components', () => {
  const { createElement } = jest.requireActual<typeof import('react')>('react');
  return {
    usePopoverContext: () => ({ closePopover: mockClosePopover }),
    XStack: ({
      children,
      onPress,
      testID,
    }: {
      children?: ReactNode;
      onPress?: () => void;
      testID?: string;
    }) =>
      createElement(
        'button',
        { 'data-testid': testID, onClick: onPress },
        children,
      ),
    SizableText: ({ children }: { children?: ReactNode }) =>
      createElement('span', null, children),
  };
});
jest.mock('@onekeyhq/kit/src/hooks/useAppNavigation', () => ({
  __esModule: true,
  default: () => ({ pushModal: mockPushModal }),
}));
jest.mock('@onekeyhq/kit/src/states/jotai/contexts/accountSelector', () => ({
  useSelectedAccount: () => ({
    selectedAccount: {
      walletId: 'wallet',
      indexedAccountId: 'account',
      deriveType: 'default',
    },
  }),
}));
jest.mock('@onekeyhq/kit/src/background/instance/backgroundApiProxy', () => ({
  __esModule: true,
  default: {
    serviceSwap: {
      getStockFundingFromToken: (params: unknown) => mockDiscover(params),
    },
  },
}));

const token = {
  networkId: 'evm--56',
  contractAddress: '0xusdc',
  symbol: 'USDC',
  decimals: 6,
};
let finishClosing: () => void = () => undefined;
beforeEach(() => {
  platformEnv.isNative = true;
  mockPushModal.mockClear();
  mockIntlError.mockClear();
  mockClosePopover.mockReset().mockReturnValue(
    new Promise((resolve) => {
      finishClosing = resolve;
    }),
  );
  mockDiscover.mockReset().mockReturnValue(new Promise(() => undefined));
});

it('waits for the native token sheet to close, then opens Swap without waiting for discovery', async () => {
  const view = render(
    <IntlProvider locale="en-US" messages={enMessages} onError={mockIntlError}>
      <SwapStockGetMore token={token} />
    </IntlProvider>,
  );
  expect(view.getByTestId('stock-pay-get-more').textContent).toBe(
    'Need USDC on BNB Chain?Swap it',
  );
  expect(mockIntlError).not.toHaveBeenCalled();
  fireEvent.click(view.getByTestId('stock-pay-get-more'));
  expect(mockClosePopover).toHaveBeenCalledTimes(1);
  expect(mockPushModal).not.toHaveBeenCalled();
  await act(async () => finishClosing());
  expect(mockPushModal).toHaveBeenCalledWith(EModalRoutes.SwapModal, {
    screen: EModalSwapRoutes.SwapStockFunding,
    params: expect.objectContaining({
      importToToken: token,
      stockFunding: expect.objectContaining({ indexedAccountId: 'account' }),
    }),
  });
});

it('keeps the web and desktop navigation immediate while the popover closes', () => {
  platformEnv.isNative = false;
  const alternateToken = { ...token, networkId: 'evm--1', symbol: 'USDT' };
  const view = render(
    <IntlProvider locale="zh-CN" messages={zhMessages} onError={mockIntlError}>
      <SwapStockGetMore token={alternateToken} />
    </IntlProvider>,
  );
  expect(view.getByTestId('stock-pay-get-more').textContent).toBe(
    '需要 Ethereum 上的 USDT？去兑换',
  );
  expect(mockIntlError).not.toHaveBeenCalled();
  fireEvent.click(view.getByTestId('stock-pay-get-more'));
  expect(mockClosePopover).toHaveBeenCalledTimes(1);
  expect(mockPushModal).toHaveBeenCalledTimes(1);
});
