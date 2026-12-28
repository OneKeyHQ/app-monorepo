/** @jest-environment jsdom */

import type { PropsWithChildren } from 'react';

import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
} from '@testing-library/react';

import platformEnv from '@onekeyhq/shared/src/platformEnv';
import type { IMarketTokenDetail } from '@onekeyhq/shared/types/market';

import {
  ViewInMarketButton,
  buildCoinMarketDetailTarget,
} from './ViewInMarketButton';

const mockCalls: string[] = [];
const mockToDetailPage = jest.fn((_target: unknown, _options: unknown) => {
  mockCalls.push('open');
});
const mockUseToDetailPage = jest.fn((_options: unknown) => mockToDetailPage);
let mockXmrUnavailable = false;
const mockFetchDetail = jest.fn<Promise<unknown>, unknown[]>();
const mockFetchVariants = jest.fn<Promise<unknown>, unknown[]>();
// The cleanup that the navigator runs when the page loses focus.
let mockBlurPage: () => void = () => {};
const mockResolveAssetId = jest.fn<Promise<unknown>, unknown[]>();
const quote = { data: { token: { name: 'ABC', price: '1' } } };

jest.mock('@onekeyhq/kit/src/background/instance/backgroundApiProxy', () => ({
  __esModule: true,
  default: {
    serviceMarket: {
      resolveNativeMarketAssetId: (...args: unknown[]) =>
        mockResolveAssetId(...args),
    },
    serviceMarketV2: {
      fetchMarketTokenDetailByTokenAddress: (...args: unknown[]) =>
        mockFetchDetail(...args),
      fetchMarketStockTokenVariants: (...args: unknown[]) =>
        mockFetchVariants(...args),
    },
  },
}));
jest.mock('@onekeyhq/kit/src/hooks/usePromiseResult', () => {
  const { useEffect, useRef, useState } =
    jest.requireActual<typeof import('react')>('react');
  return {
    usePromiseResult: (method: () => Promise<unknown>, deps: unknown[]) => {
      const [result, setResult] = useState<unknown>();
      const [isLoading, setIsLoading] = useState<boolean>();
      const methodRef = useRef(method);
      methodRef.current = method;
      const key = JSON.stringify(deps);
      useEffect(() => {
        setIsLoading(true);
        void methodRef
          .current()
          .then(setResult, () => setResult(undefined))
          .finally(() => setIsLoading(false));
      }, [key]);
      return { result, isLoading };
    },
  };
});

jest.mock('@react-navigation/native', () => {
  const { useEffect } = jest.requireActual<typeof import('react')>('react');
  return {
    useFocusEffect: (effect: () => () => void) =>
      useEffect(() => {
        const onBlur = effect();
        mockBlurPage = onBlur;
        return onBlur;
      }, [effect]),
  };
});

jest.mock('react-intl', () => ({
  useIntl: () => ({ formatMessage: ({ id }: { id: string }) => id }),
}));
jest.mock('@onekeyhq/shared/src/platformEnv', () => ({
  __esModule: true,
  default: { isNative: false, isNativeIOS: false },
}));
jest.mock('@onekeyhq/components', () => ({
  resetAboveMainRoute: () => mockCalls.push('reset'),
  XStack: ({ children }: PropsWithChildren) => <div>{children}</div>,
  Page: {
    Footer: ({
      onConfirm,
      onConfirmText,
      confirmButtonProps,
    }: {
      onConfirm: () => void;
      onConfirmText: string;
      confirmButtonProps: {
        testID: string;
        disabled: boolean;
        loading: boolean;
        opacity: number;
      };
    }) => (
      <footer>
        <button
          data-testid={confirmButtonProps.testID}
          disabled={confirmButtonProps.disabled}
          aria-busy={confirmButtonProps.loading}
          style={{ opacity: confirmButtonProps.opacity }}
          onClick={onConfirm}
        >
          {onConfirmText}
        </button>
      </footer>
    ),
  },
  Button: ({
    children,
    testID,
    loading,
    onPress,
  }: PropsWithChildren<{
    testID?: string;
    loading: boolean;
    onPress: () => void;
  }>) => (
    <button data-testid={testID} aria-busy={loading} onClick={onPress}>
      {children}
    </button>
  ),
}));
jest.mock('@onekeyhq/kit/src/hooks/useAppNavigation', () => ({
  __esModule: true,
  default: () => ({ popStack: () => mockCalls.push('close') }),
}));
jest.mock('@onekeyhq/shared/src/utils/swapXmrUtils', () => ({
  isMarketXmrUnavailableOnWeb: () => mockXmrUnavailable,
}));
jest.mock(
  '../../Market/MarketHomeV2/components/MarketTokenList/hooks/useToMarketDetailPage',
  () => ({
    useToDetailPage: (options: unknown) => mockUseToDetailPage(options),
  }),
);

const token = {
  name: 'Ethereum',
  symbol: 'eth',
  image: 'https://example.com/eth.png',
  stats: {
    currentPrice: '1000',
    performance: { priceChangePercentage24h: 1 },
    marketCap: 0,
    volume24h: 0,
  },
  detailPlatforms: {},
  platforms: {},
} as unknown as IMarketTokenDetail;

beforeEach(() => {
  mockFetchDetail.mockResolvedValue(quote);
  mockResolveAssetId.mockResolvedValue(undefined);
});

afterEach(() => {
  cleanup();
  jest.clearAllMocks();
  mockCalls.length = 0;
  mockXmrUnavailable = false;
  platformEnv.isNative = false;
  platformEnv.isNativeIOS = false;
});

it('closes the asset modal before opening Market detail', async () => {
  const target = { networkId: 'evm--1', tokenAddress: '0x1', symbol: 'ABC' };
  render(<ViewInMarketButton target={target} />);
  expect(mockUseToDetailPage).toHaveBeenCalledWith({
    switchToMarketTabFirst: true,
    from: 'WalletTokenDetails',
  });
  fireEvent.click(
    await screen.findByTestId('asset-details-view-in-market-btn'),
  );
  expect(mockCalls).toEqual(['close', 'open']);
  expect(mockToDetailPage).toHaveBeenCalledWith(target, expect.anything());
});

it('waits for the modal to be gone before opening Market on iOS', async () => {
  platformEnv.isNativeIOS = true;
  render(
    <ViewInMarketButton
      target={{ networkId: 'evm--1', tokenAddress: '0x1', symbol: 'ABC' }}
    />,
  );
  const button = await screen.findByTestId('asset-details-view-in-market-btn');
  jest.useFakeTimers();
  try {
    fireEvent.click(button);
    await act(() => jest.advanceTimersByTimeAsync(99));
    expect(mockCalls).toEqual(['reset']);
    await act(() => jest.advanceTimersByTimeAsync(1));
    expect(mockCalls).toEqual(['reset', 'open']);
  } finally {
    jest.useRealTimers();
  }
});

describe('a stock token', () => {
  const target = {
    networkId: 'evm--1',
    tokenAddress: '0xAa',
    symbol: 'AAPLon',
  };
  const variant = {
    networkId: 'evm--1',
    contractAddress: '0xaa',
    tradingEnabled: true,
    status: 'active',
  };
  beforeEach(() => {
    mockFetchDetail.mockResolvedValue({
      data: {
        token: {
          name: 'AAPLon',
          price: '1',
          stock: { underlyingAssetTicker: 'AAPL' },
        },
      },
    });
  });

  const press = async () => {
    render(<ViewInMarketButton target={target} />);
    fireEvent.click(
      await screen.findByTestId('asset-details-view-in-market-btn'),
    );
  };

  it('opens the stock page with the held token', async () => {
    mockFetchVariants.mockResolvedValue({ stockId: 'AAPL', items: [variant] });
    await press();
    expect(mockFetchVariants).toHaveBeenCalledWith({ stockId: 'AAPL' });
    expect(mockToDetailPage).toHaveBeenCalledWith(
      { ...target, stockId: 'AAPL' },
      expect.anything(),
    );
  });

  it.each([
    [
      'the held token is paused',
      () =>
        Promise.resolve({
          stockId: 'AAPL',
          items: [{ ...variant, isPaused: true }],
        }),
    ],
    [
      'the stock does not list the held token',
      () =>
        Promise.resolve({
          stockId: 'AAPL',
          items: [{ ...variant, networkId: 'evm--56' }],
        }),
    ],
    ['the stock request fails', () => Promise.reject(new Error('offline'))],
  ])('opens the token page when %s', async (_, answer) => {
    mockFetchVariants.mockImplementation(answer);
    await press();
    expect(mockToDetailPage).toHaveBeenCalledWith(target, expect.anything());
  });
});

it.each([
  ['no token', () => Promise.resolve({ data: {} })],
  [
    'an empty token',
    () => Promise.resolve({ data: { token: { name: '', price: '' } } }),
  ],
])('is hidden when Market answers with %s', async (_, answer) => {
  mockFetchDetail.mockImplementation(answer);
  const { container } = render(
    <ViewInMarketButton
      target={{ networkId: 'ada--0', tokenAddress: '', symbol: 'ADA' }}
    />,
  );
  await act(async () => {});
  expect(mockFetchDetail).toHaveBeenCalledWith('', 'ada--0', {
    autoHandleError: false,
  });
  expect(container.innerHTML).toBe('');
});

it('retries a failed quote request and hides only when all attempts fail', async () => {
  jest.useFakeTimers();
  try {
    mockFetchDetail.mockRejectedValue(new Error('offline'));
    const target = { networkId: 'evm--1', tokenAddress: '0x1', symbol: 'ABC' };
    const { container, unmount } = render(
      <ViewInMarketButton target={target} />,
    );
    await act(() => jest.advanceTimersByTimeAsync(4000));
    expect(mockFetchDetail).toHaveBeenCalledTimes(3);
    expect(container.innerHTML).toBe('');
    unmount();

    mockFetchDetail.mockReset();
    mockFetchDetail
      .mockRejectedValueOnce(new Error('offline'))
      .mockResolvedValue(quote);
    render(<ViewInMarketButton target={target} />);
    await act(() => jest.advanceTimersByTimeAsync(1000));
    expect(
      screen.queryByTestId('asset-details-view-in-market-btn'),
    ).not.toBeNull();
  } finally {
    jest.useRealTimers();
  }
});

describe('a native coin with a Market asset', () => {
  const target = {
    networkId: 'btc--0',
    tokenAddress: '',
    isNative: true,
    symbol: 'btc',
  };
  const assetTarget = { ...target, assetId: 'bitcoin', symbol: 'BTC' };

  it('shows the button without waiting for the quote and opens the asset', async () => {
    mockFetchDetail.mockReturnValue(new Promise(() => {}));
    mockResolveAssetId.mockResolvedValue('bitcoin');
    render(<ViewInMarketButton target={target} />);
    fireEvent.click(
      await screen.findByTestId('asset-details-view-in-market-btn'),
    );
    expect(mockResolveAssetId).toHaveBeenCalledWith({ networkId: 'btc--0' });
    expect(mockToDetailPage).toHaveBeenCalledWith(
      assetTarget,
      expect.anything(),
    );
  });

  it('waits for a running lookup when pressed early', async () => {
    let answer: (value: unknown) => void = () => {};
    mockResolveAssetId.mockReturnValue(
      new Promise((resolve) => {
        answer = resolve;
      }),
    );
    render(<ViewInMarketButton target={target} />);
    fireEvent.click(
      await screen.findByTestId('asset-details-view-in-market-btn'),
    );
    expect(mockCalls).toEqual([]);
    await act(async () => answer('bitcoin'));
    expect(mockCalls).toEqual(['close', 'open']);
    expect(mockToDetailPage).toHaveBeenCalledWith(
      assetTarget,
      expect.anything(),
    );
  });

  it.each([
    ['desktop', false],
    ['native', true],
  ])(
    'shows loading and ignores more presses while it waits on %s',
    async (_, isNative) => {
      platformEnv.isNative = isNative;
      let answer: (value: unknown) => void = () => {};
      mockResolveAssetId.mockReturnValue(
        new Promise((resolve) => {
          answer = resolve;
        }),
      );
      render(<ViewInMarketButton target={target} />);
      await act(async () => {});
      const button = screen.getByTestId('asset-details-view-in-market-btn');
      expect(button.getAttribute('aria-busy')).toBe('false');
      fireEvent.click(button);
      expect(button.getAttribute('aria-busy')).toBe('true');
      fireEvent.click(button);
      await act(async () => answer('bitcoin'));
      expect(mockCalls).toEqual(['close', 'open']);
      expect(button.getAttribute('aria-busy')).toBe('false');
    },
  );

  describe('drops a waiting press', () => {
    const pressAndWait = async () => {
      let answer: (value: unknown) => void = () => {};
      mockResolveAssetId.mockReturnValueOnce(
        new Promise((resolve) => {
          answer = resolve;
        }),
      );
      const view = render(<ViewInMarketButton target={target} />);
      fireEvent.click(
        await screen.findByTestId('asset-details-view-in-market-btn'),
      );
      return { ...view, answer: () => act(async () => answer('bitcoin')) };
    };

    it('when the page is closed', async () => {
      const { unmount, answer } = await pressAndWait();
      unmount();
      await answer();
      expect(mockCalls).toEqual([]);
    });

    it('when the page loses focus, and can be pressed again', async () => {
      const { answer } = await pressAndWait();
      act(() => mockBlurPage());
      await answer();
      expect(mockCalls).toEqual([]);
      fireEvent.click(screen.getByTestId('asset-details-view-in-market-btn'));
      expect(mockCalls).toEqual(['close', 'open']);
    });

    it('when the token changes', async () => {
      const { rerender, answer } = await pressAndWait();
      rerender(
        <ViewInMarketButton
          target={{ ...target, networkId: 'ltc--0', symbol: 'ltc' }}
        />,
      );
      await answer();
      expect(mockCalls).toEqual([]);
    });
  });

  it('opens the plain token when the lookup takes too long', async () => {
    mockResolveAssetId.mockReturnValue(new Promise(() => {}));
    render(<ViewInMarketButton target={target} />);
    const button = await screen.findByTestId(
      'asset-details-view-in-market-btn',
    );
    jest.useFakeTimers();
    try {
      fireEvent.click(button);
      await act(() => jest.advanceTimersByTimeAsync(1500));
    } finally {
      jest.useRealTimers();
    }
    expect(mockToDetailPage).toHaveBeenCalledWith(target, expect.anything());
  });
});

it('does not keep the button of the previous token', async () => {
  const { container, rerender } = render(
    <ViewInMarketButton
      target={{ networkId: 'evm--1', tokenAddress: '0x1', symbol: 'ABC' }}
    />,
  );
  await screen.findByTestId('asset-details-view-in-market-btn');
  mockFetchDetail.mockReturnValue(new Promise(() => {}));
  rerender(
    <ViewInMarketButton
      target={{ networkId: 'ada--0', tokenAddress: '', symbol: 'ADA' }}
    />,
  );
  expect(container.innerHTML).toBe('');
});

it('is hidden for an asset Market cannot show on this platform', async () => {
  mockXmrUnavailable = true;
  const { container } = render(
    <ViewInMarketButton
      target={{ networkId: 'xmr--0', tokenAddress: '', symbol: 'XMR' }}
    />,
  );
  await act(async () => {});
  expect(container.innerHTML).toBe('');
});

describe('on native', () => {
  const target = { networkId: 'evm--1', tokenAddress: '0x1', symbol: 'ABC' };
  const getButton = () =>
    screen.getByTestId<HTMLButtonElement>('asset-details-view-in-market-btn');
  beforeEach(() => {
    platformEnv.isNative = true;
  });

  it('keeps the footer place until the quote arrives', async () => {
    let answer: (value: unknown) => void = () => {};
    mockFetchDetail.mockReturnValue(
      new Promise((resolve) => {
        answer = resolve;
      }),
    );
    render(<ViewInMarketButton target={target} />);
    expect(getButton().disabled).toBe(true);
    expect(getButton().style.opacity).toBe('0');
    await act(async () => answer(quote));
    expect(getButton().disabled).toBe(false);
    expect(getButton().style.opacity).toBe('1');
    fireEvent.click(getButton());
    expect(mockCalls).toEqual(['close', 'open']);
  });

  it.each([
    ['has no quote', () => Promise.resolve({ data: {} })],
    ['cannot be reached', () => Promise.reject(new Error('offline'))],
  ])('drops the footer when Market %s', async (_, answer) => {
    jest.useFakeTimers();
    try {
      mockFetchDetail.mockImplementation(answer);
      const { container } = render(<ViewInMarketButton target={target} />);
      await act(() => jest.advanceTimersByTimeAsync(4000));
      expect(container.innerHTML).toBe('');
    } finally {
      jest.useRealTimers();
    }
  });
});

it('has no target for a coin that maps to no chain', () => {
  expect(
    buildCoinMarketDetailTarget({ coinGeckoId: 'stellar', token }),
  ).toBeUndefined();
});

it('opens the network and contract the wallet holds', () => {
  const target = buildCoinMarketDetailTarget({
    coinGeckoId: 'ethereum',
    token,
    preferredToken: {
      networkId: 'evm--10',
      tokenAddress: '',
      isNative: true,
    },
  });
  // Market does not know CoinGecko IDs.
  expect(target).not.toHaveProperty('marketTokenId');
  expect(target).toMatchObject({
    networkId: 'evm--10',
    tokenAddress: '',
    isNative: true,
    tokenDetailPreview: { name: 'Ethereum', networkId: 'evm--10' },
  });
});

it('opens the native coin when CoinGecko lists it under a contract', () => {
  const contract = '0x0000000000000000000000000000000000001010';
  expect(
    buildCoinMarketDetailTarget({
      coinGeckoId: 'polygon-ecosystem-token',
      token: {
        ...token,
        symbol: 'pol',
        detailPlatforms: {
          'evm--137': {
            contract_address: contract,
            onekeyNetworkId: 'evm--137',
            isNative: false,
            tokenAddress: contract,
          },
        },
      } as unknown as IMarketTokenDetail,
      preferredToken: {
        networkId: 'evm--137',
        tokenAddress: '',
        isNative: true,
      },
    }),
  ).toMatchObject({
    networkId: 'evm--137',
    tokenAddress: '',
    isNative: true,
    tokenDetailPreview: { address: '', isNative: true },
  });
});
