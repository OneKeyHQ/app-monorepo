import type {
  IFetchLimitOrderRes,
  ISwapToken,
  ISwapTxHistory,
} from '@onekeyhq/shared/types/swap/types';
import {
  EProtocolOfExchange,
  ESwapLimitOrderStatus,
  ESwapTxHistoryStatus,
} from '@onekeyhq/shared/types/swap/types';

import {
  buildSwapRecentTokenPairsFromHistory,
  filterSwapMarketHistoryItems,
  getSwapLimitOpenOrderCount,
  getSwapMarketPendingHistoryCount,
  getSwapMarketPendingHistoryKey,
  isStockSwapHistoryItem,
  isSwapLimitHistoryTypeSupported,
  isSwapLimitOpenOrder,
  isSwapMarketHistoryItem,
  mixSwapHistoryWithLimitOrders,
  resolveSwapIncomingFunds,
  selectSwapIncomingOrders,
} from './swapMarketHistory';

const token: ISwapToken = {
  networkId: 'evm--1',
  contractAddress: '0xtoken',
  decimals: 18,
  symbol: 'TOKEN',
};

function createToken(
  symbol: string,
  contractAddress = `0x${symbol}`,
  extra?: Partial<ISwapToken>,
) {
  return {
    ...token,
    contractAddress,
    symbol,
    ...extra,
  };
}

function createHistoryItem({
  protocol,
  fromToken = token,
  toToken = token,
  created = Date.now(),
}: {
  protocol: EProtocolOfExchange;
  fromToken?: ISwapToken;
  toToken?: ISwapToken;
  created?: number;
}): ISwapTxHistory {
  return {
    protocol,
    status: ESwapTxHistoryStatus.PENDING,
    currency: '$',
    accountInfo: {
      sender: {
        networkId: token.networkId,
      },
      receiver: {
        networkId: token.networkId,
      },
    },
    baseInfo: {
      fromToken,
      toToken,
      fromAmount: '1',
      toAmount: '1',
    },
    txInfo: {
      sender: '0xsender',
      receiver: '0xreceiver',
      txId: `${protocol}-${created}-tx`,
    },
    date: {
      created,
      updated: created,
    },
    swapInfo: {
      instantRate: '',
      provider: {
        provider: 'onekey',
        providerName: 'OneKey',
      },
      orderId: 'order-1',
    },
  };
}

function createLimitOrder(status: ESwapLimitOrderStatus): IFetchLimitOrderRes {
  return {
    status,
  } as IFetchLimitOrderRes;
}

describe('swapMarketHistory', () => {
  it('supports the Limit history category only outside native apps', () => {
    expect(isSwapLimitHistoryTypeSupported({ isNative: false })).toBe(true);
    expect(isSwapLimitHistoryTypeSupported({})).toBe(true);
    expect(isSwapLimitHistoryTypeSupported({ isNative: true })).toBe(false);
  });

  it('keeps stock orders in the market history bucket', () => {
    expect(
      isSwapMarketHistoryItem(
        createHistoryItem({ protocol: EProtocolOfExchange.STOCK }),
      ),
    ).toBe(true);
  });

  it('detects stock trades via the token isStock flag', () => {
    const stockToken = createToken('AAPLon', '0xAAPLon', { isStock: true });
    const usdc = createToken('USDC', '0xUSDC');
    // Buy (pay stablecoin -> receive stock), protocol echoed as SWAP fallback
    expect(
      isStockSwapHistoryItem(
        createHistoryItem({
          protocol: EProtocolOfExchange.SWAP,
          fromToken: usdc,
          toToken: stockToken,
        }),
      ),
    ).toBe(true);
    // Sell (pay stock -> receive stablecoin)
    expect(
      isStockSwapHistoryItem(
        createHistoryItem({
          protocol: EProtocolOfExchange.SWAP,
          fromToken: stockToken,
          toToken: usdc,
        }),
      ),
    ).toBe(true);
    // Plain swap, no stock token
    expect(
      isStockSwapHistoryItem(
        createHistoryItem({
          protocol: EProtocolOfExchange.SWAP,
          fromToken: usdc,
          toToken: createToken('ETH'),
        }),
      ),
    ).toBe(false);
    // Item that does carry protocol === STOCK still counts
    expect(
      isStockSwapHistoryItem(
        createHistoryItem({ protocol: EProtocolOfExchange.STOCK }),
      ),
    ).toBe(true);
  });

  it('excludes limit orders from the market history bucket', () => {
    expect(
      isSwapMarketHistoryItem(
        createHistoryItem({ protocol: EProtocolOfExchange.LIMIT }),
      ),
    ).toBe(false);
  });

  it('keeps stock history in the swap market history bucket', () => {
    const stockHistory = createHistoryItem({
      protocol: EProtocolOfExchange.STOCK,
    });
    const stockFallbackHistory = createHistoryItem({
      protocol: EProtocolOfExchange.SWAP,
      toToken: createToken('AAPLon', '0xAAPLon', { isStock: true }),
    });
    const swapHistory = createHistoryItem({
      protocol: EProtocolOfExchange.SWAP,
    });
    const histories = [stockHistory, stockFallbackHistory, swapHistory];

    expect(
      filterSwapMarketHistoryItems({
        items: histories,
        protocol: EProtocolOfExchange.STOCK,
      }),
    ).toEqual([stockHistory, stockFallbackHistory]);
    expect(
      filterSwapMarketHistoryItems({
        items: histories,
        protocol: EProtocolOfExchange.SWAP,
      }),
    ).toEqual([stockHistory, stockFallbackHistory, swapHistory]);
    expect(
      filterSwapMarketHistoryItems({
        items: histories,
      }),
    ).toEqual([stockHistory, stockFallbackHistory, swapHistory]);
  });

  it('counts stock pending history in the swap market pending bucket', () => {
    const stockHistory = createHistoryItem({
      protocol: EProtocolOfExchange.STOCK,
    });
    const swapHistory = createHistoryItem({
      protocol: EProtocolOfExchange.SWAP,
    });
    const histories = [stockHistory, swapHistory];

    expect(
      getSwapMarketPendingHistoryCount(histories, EProtocolOfExchange.SWAP),
    ).toBe(2);
    expect(
      getSwapMarketPendingHistoryKey(histories, EProtocolOfExchange.SWAP),
    ).toBe(
      `${stockHistory.txInfo.txId}:pending|${swapHistory.txInfo.txId}:pending`,
    );
  });

  it('counts only open and presignature-pending limit orders as active', () => {
    expect(
      isSwapLimitOpenOrder(
        createLimitOrder(ESwapLimitOrderStatus.PRESIGNATURE_PENDING),
      ),
    ).toBe(true);
    expect(
      isSwapLimitOpenOrder(createLimitOrder(ESwapLimitOrderStatus.OPEN)),
    ).toBe(true);
    expect(
      isSwapLimitOpenOrder(createLimitOrder(ESwapLimitOrderStatus.FULFILLED)),
    ).toBe(false);
    expect(
      getSwapLimitOpenOrderCount([
        createLimitOrder(ESwapLimitOrderStatus.PRESIGNATURE_PENDING),
        createLimitOrder(ESwapLimitOrderStatus.OPEN),
        createLimitOrder(ESwapLimitOrderStatus.CANCELLED),
      ]),
    ).toBe(2);
  });

  it('mixes finished limit orders among the trades by date', () => {
    const trade = (created: number) =>
      createHistoryItem({ protocol: EProtocolOfExchange.SWAP, created });
    const order = (createdAt: number, status: ESwapLimitOrderStatus) =>
      ({ orderId: `${createdAt}`, createdAt, status }) as IFetchLimitOrderRes;
    const trades = [trade(40), trade(20)];
    const filled = order(30, ESwapLimitOrderStatus.FULFILLED);
    const cancelled = order(10, ESwapLimitOrderStatus.CANCELLED);

    expect(
      mixSwapHistoryWithLimitOrders(trades, [
        cancelled,
        order(50, ESwapLimitOrderStatus.OPEN),
        filled,
        order(60, ESwapLimitOrderStatus.PRESIGNATURE_PENDING),
      ]),
    ).toEqual([trades[0], filled, trades[1], cancelled]);
  });

  it('builds recent token pairs from stock histories only', () => {
    const usdc = createToken('USDC', '0xUSDC', {
      balanceParsed: '100',
      fiatValue: '100',
      price: '1',
    });
    const apple = createToken('AAPLon', '0xAAPLon', {
      balanceParsed: '1',
      fiatValue: '200',
      isStock: true,
      price: '200',
    });
    const nvidia = createToken('NVDAon');
    const histories = [
      createHistoryItem({
        protocol: EProtocolOfExchange.SWAP,
        fromToken: usdc,
        toToken: createToken('ETH'),
        created: 4,
      }),
      createHistoryItem({
        protocol: EProtocolOfExchange.STOCK,
        fromToken: usdc,
        toToken: apple,
        created: 3,
      }),
      createHistoryItem({
        protocol: EProtocolOfExchange.STOCK,
        fromToken: apple,
        toToken: usdc,
        created: 2,
      }),
      createHistoryItem({
        protocol: EProtocolOfExchange.STOCK,
        fromToken: usdc,
        toToken: nvidia,
        created: 1,
      }),
    ];

    const recentTokenPairs = buildSwapRecentTokenPairsFromHistory({
      items: histories,
      protocol: EProtocolOfExchange.STOCK,
    });

    expect(recentTokenPairs).toHaveLength(3);
    expect(recentTokenPairs[0].fromToken).toMatchObject({
      contractAddress: usdc.contractAddress,
      networkId: usdc.networkId,
      symbol: usdc.symbol,
    });
    expect(recentTokenPairs[0].toToken).toMatchObject({
      contractAddress: apple.contractAddress,
      isStock: true,
      networkId: apple.networkId,
      symbol: apple.symbol,
    });
    expect(recentTokenPairs[1].fromToken).toMatchObject({
      contractAddress: apple.contractAddress,
      isStock: true,
      networkId: apple.networkId,
      symbol: apple.symbol,
    });
    expect(recentTokenPairs[1].toToken).toMatchObject({
      contractAddress: usdc.contractAddress,
      networkId: usdc.networkId,
      symbol: usdc.symbol,
    });
    expect(recentTokenPairs[2].fromToken).toMatchObject({
      contractAddress: usdc.contractAddress,
      networkId: usdc.networkId,
      symbol: usdc.symbol,
    });
    expect(recentTokenPairs[2].toToken).toMatchObject({
      contractAddress: nvidia.contractAddress,
      networkId: nvidia.networkId,
      symbol: nvidia.symbol,
    });
    expect(recentTokenPairs[0].fromToken).not.toHaveProperty('balanceParsed');
    expect(recentTokenPairs[0].fromToken).not.toHaveProperty('fiatValue');
    expect(recentTokenPairs[0].fromToken).not.toHaveProperty('price');
    expect(recentTokenPairs[0].toToken).not.toHaveProperty('balanceParsed');
    expect(recentTokenPairs[0].toToken).not.toHaveProperty('fiatValue');
    expect(recentTokenPairs[0].toToken).not.toHaveProperty('price');
  });
});

describe('swap incoming funds', () => {
  const usdc = createToken('USDC', '0xUSDC', { networkId: 'evm--56' });
  const receiver = '0xAbC123';

  function createIncoming({
    orderId,
    status = ESwapTxHistoryStatus.PENDING,
    toAmount = '1',
    toToken = usdc,
    to = receiver,
    created = 1,
  }: {
    orderId: string;
    status?: ESwapTxHistoryStatus;
    toAmount?: string;
    toToken?: ISwapToken;
    to?: string;
    created?: number;
  }): ISwapTxHistory {
    const item = createHistoryItem({
      protocol: EProtocolOfExchange.SWAP,
      toToken,
      created,
    });
    return {
      ...item,
      status,
      baseInfo: { ...item.baseInfo, toAmount },
      txInfo: { ...item.txInfo, receiver: to },
      swapInfo: { ...item.swapInfo, orderId },
    };
  }

  it('selects orders paying the token to the receiver, newest first', () => {
    const list = [
      createIncoming({ orderId: 'old', created: 1 }),
      createIncoming({
        orderId: 'new',
        created: 2,
        to: receiver.toLowerCase(),
      }),
      createIncoming({ orderId: 'other-token', toToken: createToken('USDT') }),
      createIncoming({ orderId: 'other-receiver', to: '0xdef' }),
      null,
    ];
    expect(
      selectSwapIncomingOrders({
        swapHistoryPendingList: list,
        token: { networkId: 'evm--56', contractAddress: '0xusdc' },
        receiverAddress: receiver,
      }).map((item) => item.swapInfo.orderId),
    ).toEqual(['new', 'old']);
    expect(
      selectSwapIncomingOrders({
        swapHistoryPendingList: list,
        token: usdc,
        receiverAddress: undefined,
      }),
    ).toEqual([]);
  });

  it('leaves private send, limit and TWAP orders out', () => {
    const withProtocol = (orderId: string, protocol: EProtocolOfExchange) => ({
      ...createIncoming({ orderId }),
      protocol,
    });
    expect(
      selectSwapIncomingOrders({
        swapHistoryPendingList: [
          createIncoming({ orderId: 'swap' }),
          withProtocol('private', EProtocolOfExchange.PRIVATE_SEND),
          withProtocol('limit', EProtocolOfExchange.LIMIT),
          withProtocol('twap', EProtocolOfExchange.TWAP),
        ],
        token: usdc,
        receiverAddress: receiver,
      }).map((item) => item.swapInfo.orderId),
    ).toEqual(['swap']);
  });

  it('sums pending orders', () => {
    expect(
      resolveSwapIncomingFunds({
        orders: [
          createIncoming({ orderId: 'a', toAmount: '2.9719' }),
          createIncoming({ orderId: 'b', toAmount: '1.5' }),
          createIncoming({ orderId: 'c', toAmount: 'bad' }),
        ],
        watchedKeys: new Set(),
        dismissedKeys: new Set(),
      }),
    ).toMatchObject({ phase: 'pending', totalAmount: '4.4719' });
  });

  it('only reports settled orders that were watched while pending', () => {
    const arrived = createIncoming({
      orderId: 'a',
      status: ESwapTxHistoryStatus.SUCCESS,
    });
    expect(
      resolveSwapIncomingFunds({
        orders: [arrived],
        watchedKeys: new Set(),
        dismissedKeys: new Set(),
      }),
    ).toBeUndefined();
    expect(
      resolveSwapIncomingFunds({
        orders: [arrived],
        watchedKeys: new Set(['a']),
        dismissedKeys: new Set(),
      }),
    ).toMatchObject({ phase: 'arrived', totalAmount: '1' });
    expect(
      resolveSwapIncomingFunds({
        orders: [arrived],
        watchedKeys: new Set(['a']),
        dismissedKeys: new Set(['a']),
      }),
    ).toBeUndefined();
  });

  const phaseByStatus: [ESwapTxHistoryStatus, string | undefined][] = [
    [ESwapTxHistoryStatus.PENDING, 'pending'],
    [ESwapTxHistoryStatus.DEPOSIT_SUCCESS, 'pending'],
    [ESwapTxHistoryStatus.SUCCESS, 'arrived'],
    [ESwapTxHistoryStatus.PARTIALLY_FILLED, 'arrived'],
    [ESwapTxHistoryStatus.FAILED, 'failed'],
    [ESwapTxHistoryStatus.REFUNDED, 'failed'],
    [ESwapTxHistoryStatus.EXPIRED, 'failed'],
    [ESwapTxHistoryStatus.CANCELING, undefined],
    [ESwapTxHistoryStatus.CANCELED, undefined],
  ];

  it('maps every order status', () => {
    expect(phaseByStatus.map(([status]) => status).toSorted()).toEqual(
      Object.values(ESwapTxHistoryStatus).toSorted(),
    );
  });

  it.each(phaseByStatus)('shows a watched %s order as %s', (status, phase) => {
    expect(
      resolveSwapIncomingFunds({
        orders: [createIncoming({ orderId: 'a', status })],
        watchedKeys: new Set(['a']),
        dismissedKeys: new Set(),
      })?.phase,
    ).toBe(phase);
  });

  it('ranks pending over failed over arrived', () => {
    const watchedKeys = new Set(['ok', 'refund']);
    const ok = createIncoming({
      orderId: 'ok',
      status: ESwapTxHistoryStatus.SUCCESS,
    });
    const refund = createIncoming({
      orderId: 'refund',
      status: ESwapTxHistoryStatus.REFUNDED,
    });
    const pending = createIncoming({ orderId: 'pending' });
    const dismissedKeys = new Set<string>();
    expect(
      resolveSwapIncomingFunds({
        orders: [ok, refund, pending],
        watchedKeys,
        dismissedKeys,
      })?.phase,
    ).toBe('pending');
    expect(
      resolveSwapIncomingFunds({
        orders: [ok, refund],
        watchedKeys,
        dismissedKeys,
      })?.phase,
    ).toBe('failed');
  });

  it('lists every watched arrival, including ones behind a pending order', () => {
    expect(
      resolveSwapIncomingFunds({
        orders: [
          createIncoming({ orderId: 'b' }),
          createIncoming({
            orderId: 'a',
            status: ESwapTxHistoryStatus.SUCCESS,
          }),
        ],
        watchedKeys: new Set(['a', 'b']),
        dismissedKeys: new Set(),
      }),
    ).toMatchObject({ phase: 'pending', arrivedKeys: ['a'] });
  });
});
