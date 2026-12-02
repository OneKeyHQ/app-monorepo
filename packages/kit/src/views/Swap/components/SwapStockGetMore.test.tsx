/** @jest-environment jsdom */

import type { ReactNode } from 'react';

import { act, fireEvent, render } from '@testing-library/react';

import platformEnv from '@onekeyhq/shared/src/platformEnv';
import { EModalRoutes, EModalSwapRoutes } from '@onekeyhq/shared/src/routes';

import { SwapStockGetMore } from './SwapStockGetMore';

const mockPushModal = jest.fn();
const mockClosePopover = jest.fn<Promise<void>, []>();
const mockDiscover = jest.fn<Promise<undefined>, [unknown]>();
const mockIntlError = jest.fn<void, [unknown]>();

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
jest.mock('react-intl', () => {
  const { createIntl } =
    jest.requireActual<typeof import('react-intl')>('react-intl');
  return {
    useIntl: () =>
      createIntl({
        locale: 'zh-CN',
        // Intentionally omit the temporary action from this partial catalog.
        messages: {
          'earn.not_enough_token': 'Not enough {token}?',
        } as NonNullable<Parameters<typeof createIntl>[0]['messages']>,
        onError: mockIntlError,
      }),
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
  const view = render(<SwapStockGetMore token={token} />);
  expect(view.getByTestId('stock-pay-get-more').textContent).toBe(
    'Not enough USDC?Get more',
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
  const view = render(<SwapStockGetMore token={token} />);
  fireEvent.click(view.getByTestId('stock-pay-get-more'));
  expect(mockClosePopover).toHaveBeenCalledTimes(1);
  expect(mockPushModal).toHaveBeenCalledTimes(1);
});
