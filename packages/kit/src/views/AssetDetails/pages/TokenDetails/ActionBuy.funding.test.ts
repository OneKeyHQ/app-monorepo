/** @jest-environment jsdom */
import { createElement } from 'react';

import { fireEvent, render, screen } from '@testing-library/react';

import ActionBuy, { openFiatCryptoWidget } from './ActionBuy';

const mockBackupCheck = jest.fn<Promise<boolean>, unknown[]>();
const mockWidgetUrl = jest.fn<Promise<{ url: string }>, unknown[]>();
const mockOpenUrl = jest.fn<void, unknown[]>();
const mockIsTokenSupported = jest.fn<Promise<boolean>, unknown[]>();
const mockTryOpenHeadlessBuy = jest.fn<Promise<boolean>, unknown[]>();
const mockToastError = jest.fn();
let mockSupportLoader: (() => Promise<unknown>) | undefined;
let mockSupport = { buy: false, sell: false, resolved: true };

jest.mock('@onekeyhq/components', () => ({
  Toast: { error: (...args: unknown[]): unknown => mockToastError(...args) },
}));
jest.mock('react-intl', () => ({
  useIntl: () => ({ formatMessage: ({ id }: { id: string }) => id }),
}));
jest.mock('@onekeyhq/kit/src/hooks/usePromiseResult', () => ({
  usePromiseResult: (loader: () => Promise<unknown>) => {
    mockSupportLoader = loader;
    return { result: mockSupport };
  },
}));
jest.mock('@onekeyhq/kit/src/hooks/useUserWalletProfile', () => ({
  useUserWalletProfile: () => ({ isSoftwareWalletOnlyUser: true }),
}));
jest.mock('@onekeyhq/kit/src/background/instance/backgroundApiProxy', () => ({
  __esModule: true,
  default: {
    serviceAccount: {
      checkIsWalletNotBackedUp: (...args: unknown[]) =>
        mockBackupCheck(...args),
    },
    serviceFiatCrypto: {
      generateWidgetUrl: (...args: unknown[]) => mockWidgetUrl(...args),
      isTokenSupported: (...args: unknown[]) => mockIsTokenSupported(...args),
    },
  },
}));
jest.mock(
  '@onekeyhq/kit/src/views/FiatCrypto/utils/openFiatCryptoOrHeadless',
  () => ({
    ...jest.requireActual<
      typeof import('@onekeyhq/kit/src/views/FiatCrypto/utils/openFiatCryptoOrHeadless')
    >('@onekeyhq/kit/src/views/FiatCrypto/utils/openFiatCryptoOrHeadless'),
    tryOpenHeadlessBuy: (...args: unknown[]) => mockTryOpenHeadlessBuy(...args),
  }),
);
jest.mock(
  '@onekeyhq/kit/src/views/Home/components/WalletActions/RawActions',
  () => ({
    ActionItem: ({
      label,
      disabled,
      onPress,
    }: {
      label: string;
      disabled: boolean;
      onPress: () => void;
    }) =>
      createElement(
        'button',
        { type: 'button', disabled, onClick: onPress },
        label,
      ),
  }),
);
jest.mock('@onekeyhq/shared/src/logger/logger', () => ({
  defaultLogger: {
    wallet: { walletActions: { buyStarted: jest.fn(), actionBuy: jest.fn() } },
  },
}));
jest.mock('@onekeyhq/shared/src/platformEnv', () => ({
  __esModule: true,
  default: { isDesktop: true },
}));
jest.mock('@onekeyhq/shared/src/utils/openUrlUtils', () => ({
  openFiatCryptoUrl: (...args: unknown[]) => mockOpenUrl(...args),
  openUrlExternal: jest.fn(),
}));

const params = {
  type: 'buy' as const,
  networkId: 'evm--1',
  tokenAddress: '0xtoken',
  tokenSymbol: 'USDC',
  accountId: 'account-a',
  walletId: 'wallet-a',
  source: 'earn' as const,
  isSoftwareWalletOnlyUser: true,
};

beforeEach(() => {
  mockBackupCheck.mockReset().mockResolvedValue(false);
  mockWidgetUrl
    .mockReset()
    .mockResolvedValue({ url: 'https://example.test/buy' });
  mockOpenUrl.mockReset();
  mockSupport = { buy: false, sell: false, resolved: true };
  mockSupportLoader = undefined;
  mockIsTokenSupported.mockReset().mockResolvedValue(true);
  mockTryOpenHeadlessBuy.mockReset().mockResolvedValue(false);
  mockToastError.mockReset();
});

it('checks only buy support for a funding action', async () => {
  render(
    createElement(ActionBuy, {
      ...params,
      walletType: 'hd',
      buyOnly: true,
      showButtonStyle: true,
      label: 'Buy',
    }),
  );
  await expect(mockSupportLoader?.()).resolves.toEqual({
    buy: true,
    sell: false,
    resolved: true,
  });
  expect(mockIsTokenSupported).toHaveBeenCalledTimes(1);
  expect(mockIsTokenSupported).toHaveBeenCalledWith(
    expect.objectContaining({ type: 'buy' }),
  );
});

it('keeps checking both directions for the existing general action', async () => {
  render(
    createElement(ActionBuy, {
      ...params,
      walletType: 'hd',
      showButtonStyle: true,
      label: 'Buy',
    }),
  );
  await expect(mockSupportLoader?.()).resolves.toEqual({
    buy: true,
    sell: true,
    resolved: true,
  });
  expect(mockIsTokenSupported).toHaveBeenCalledTimes(2);
});

it('does not offer a sell-only token as a buy action', () => {
  mockSupport = { buy: false, sell: true, resolved: true };
  render(
    createElement(ActionBuy, {
      ...params,
      walletType: 'hd',
      buyOnly: true,
      showButtonStyle: true,
      label: 'Buy',
    }),
  );
  const button = screen.getByRole('button', { name: 'Buy' });
  expect(button.hasAttribute('disabled')).toBe(true);
  fireEvent.click(button);
  expect(mockWidgetUrl).not.toHaveBeenCalled();
});

it('does not open a buy URL after its owner becomes stale while the URL is loading', async () => {
  const started = Promise.withResolvers<void>();
  const result = Promise.withResolvers<{ url: string }>();
  mockWidgetUrl.mockImplementation(() => {
    started.resolve();
    return result.promise;
  });
  let current = true;
  const pending = openFiatCryptoWidget({
    ...params,
    actionGuard: { isCurrent: () => current, verifyCurrent: async () => true },
  });
  await started.promise;
  current = false;
  result.resolve({ url: 'https://example.test/buy' });
  await expect(pending).resolves.toBe(false);
  expect(mockOpenUrl).not.toHaveBeenCalled();
});

it('does not request a buy URL after the owner changes during the backup check', async () => {
  const started = Promise.withResolvers<void>();
  const result = Promise.withResolvers<boolean>();
  mockBackupCheck.mockImplementation(() => {
    started.resolve();
    return result.promise;
  });
  let current = true;
  const pending = openFiatCryptoWidget({
    ...params,
    actionGuard: { isCurrent: () => current, verifyCurrent: async () => true },
  });
  await started.promise;
  current = false;
  result.resolve(false);
  await expect(pending).resolves.toBe(false);
  expect(mockWidgetUrl).not.toHaveBeenCalled();
  expect(mockOpenUrl).not.toHaveBeenCalled();
});

it('opens the buy URL when the same owner remains current', async () => {
  await expect(
    openFiatCryptoWidget({
      ...params,
      actionGuard: { isCurrent: () => true, verifyCurrent: async () => true },
    }),
  ).resolves.toBe(true);
  expect(mockWidgetUrl).toHaveBeenCalledWith(
    expect.objectContaining({ type: 'buy' }),
  );
  expect(mockOpenUrl).toHaveBeenCalledWith('https://example.test/buy');
});

// Earn's ways row keeps its state when nothing opened (useEarnWays)
describe('what openFiatCryptoWidget resolves', () => {
  it('is false for a wallet not backed up', async () => {
    mockBackupCheck.mockResolvedValue(true);
    await expect(openFiatCryptoWidget(params)).resolves.toBe(false);
    expect(mockWidgetUrl).not.toHaveBeenCalled();
  });

  it('is false without a widget URL', async () => {
    mockWidgetUrl.mockResolvedValue({ url: '' });
    await expect(openFiatCryptoWidget(params)).resolves.toBe(false);
    expect(mockToastError).toHaveBeenCalledTimes(1);
    expect(mockOpenUrl).not.toHaveBeenCalled();
  });

  it('is true once the native headless buy takes it', async () => {
    mockTryOpenHeadlessBuy.mockResolvedValue(true);
    await expect(openFiatCryptoWidget(params)).resolves.toBe(true);
    expect(mockWidgetUrl).not.toHaveBeenCalled();
  });

  it('is false for an owner already stale', async () => {
    await expect(
      openFiatCryptoWidget({
        ...params,
        actionGuard: {
          isCurrent: () => false,
          verifyCurrent: async () => true,
        },
      }),
    ).resolves.toBe(false);
    expect(mockBackupCheck).not.toHaveBeenCalled();
  });
});
