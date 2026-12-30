import {
  createMemoryStorage,
  withMemoryStorage,
} from '@onekeyhq/shared/src/test-utils/mocks/memoryStorage';
import { ENetworkStatus, type IServerNetwork } from '@onekeyhq/shared/types';
import type {
  ISwapToken,
  ISwapTxHistory,
} from '@onekeyhq/shared/types/swap/types';
import {
  EProtocolOfExchange,
  ESwapTxHistoryStatus,
} from '@onekeyhq/shared/types/swap/types';

import {
  type ISwapTxHistoryPersistList,
  SimpleDbEntitySwapHistory,
} from './SimpleDbEntitySwapHistory';

const baseToken: ISwapToken = {
  networkId: 'evm--1',
  contractAddress: '0xtoken',
  decimals: 18,
  symbol: 'TOKEN',
};

function createToken(
  symbol: string,
  contractAddress = `0x${symbol}`,
  extra?: Partial<ISwapToken>,
): ISwapToken {
  return { ...baseToken, contractAddress, symbol, ...extra };
}

const usdc = createToken('USDC', '0xUSDC');
const stockToken = createToken('AAPLon', '0xAAPLon', { isStock: true });
const dynamicToken = createToken('RHE', '0xRHE', {
  networkId: 'evm--4663',
  networkLogoURI: 'https://example.com/robinhood-token.png',
});
const dynamicNetwork: IServerNetwork = {
  id: 'evm--4663',
  impl: 'evm',
  chainId: '4663',
  name: 'Robinhood',
  code: 'robinhood',
  shortname: 'Robinhood',
  shortcode: 'robinhood',
  symbol: 'ETH',
  logoURI: 'https://example.com/robinhood.png',
  decimals: 18,
  feeMeta: { decimals: 18, symbol: 'ETH' },
  defaultEnabled: true,
  status: ENetworkStatus.LISTED,
  isTestnet: false,
};

function createHistoryItem({
  id,
  protocol,
  status,
  fromToken = usdc,
  toToken = usdc,
}: {
  id: string;
  protocol: EProtocolOfExchange;
  status: ESwapTxHistoryStatus;
  fromToken?: ISwapToken;
  toToken?: ISwapToken;
}): ISwapTxHistory {
  return {
    protocol,
    status,
    currency: '$',
    accountInfo: {
      sender: { networkId: baseToken.networkId },
      receiver: { networkId: baseToken.networkId },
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
      txId: id,
    },
    date: { created: 1, updated: 1 },
    swapInfo: {
      instantRate: '',
      provider: { provider: 'onekey', providerName: 'OneKey' },
      orderId: id,
    },
  };
}

// Buy stock = pay stablecoin -> receive stock token (protocol echoed as SWAP).
const stockPending = createHistoryItem({
  id: 'stock-pending',
  protocol: EProtocolOfExchange.SWAP,
  status: ESwapTxHistoryStatus.PENDING,
  fromToken: usdc,
  toToken: stockToken,
});
const stockSuccess = createHistoryItem({
  id: 'stock-success',
  protocol: EProtocolOfExchange.STOCK,
  status: ESwapTxHistoryStatus.SUCCESS,
  fromToken: stockToken,
  toToken: usdc,
});
const swapPending = createHistoryItem({
  id: 'swap-pending',
  protocol: EProtocolOfExchange.SWAP,
  status: ESwapTxHistoryStatus.PENDING,
  fromToken: usdc,
  toToken: createToken('ETH'),
});
const swapSuccess = createHistoryItem({
  id: 'swap-success',
  protocol: EProtocolOfExchange.SWAP,
  status: ESwapTxHistoryStatus.SUCCESS,
  fromToken: usdc,
  toToken: createToken('ETH'),
});

it('does not overwrite a concurrent terminal success with a stale failure snapshot', async () => {
  const entity = new SimpleDbEntitySwapHistory();
  const expected = createHistoryItem({
    id: 'same-tx',
    protocol: EProtocolOfExchange.SWAP,
    status: ESwapTxHistoryStatus.PENDING,
  });
  const success = { ...expected, status: ESwapTxHistoryStatus.SUCCESS };
  let stored: ISwapTxHistoryPersistList = { histories: [success] };
  jest.spyOn(entity, 'setRawData').mockImplementation(async (data) => {
    stored = typeof data === 'function' ? await data(stored) : data;
    return stored;
  });
  await expect(
    entity.markEarnSwapSourceFailed(expected),
  ).resolves.toBeUndefined();
  expect(stored.histories[0].status).toBe(ESwapTxHistoryStatus.SUCCESS);
});

it('marks a matching history despite different token metadata and clears its outbox entry', async () => {
  const entity = new SimpleDbEntitySwapHistory();
  const expected = createHistoryItem({
    id: 'same-tx',
    protocol: EProtocolOfExchange.SWAP,
    status: ESwapTxHistoryStatus.PENDING,
  });
  const quoted = {
    ...expected,
    baseInfo: {
      ...expected.baseInfo,
      fromToken: {
        ...expected.baseInfo.fromToken,
        contractAddress:
          expected.baseInfo.fromToken.contractAddress.toLowerCase(),
        price: '42',
      },
    },
  };
  let stored: ISwapTxHistoryPersistList = {
    histories: [quoted],
    pendingWrites: [expected],
  };
  jest.spyOn(entity, 'setRawData').mockImplementation(async (data) => {
    stored = typeof data === 'function' ? await data(stored) : data;
    return stored;
  });
  await entity.markEarnSwapSourceFailed(expected);
  expect(stored.histories[0]).toMatchObject({
    sourceTxFailed: true,
    baseInfo: { fromToken: { price: '42' } },
  });
  expect(stored.pendingWrites).toEqual([]);
});

it('preserves another transaction’s pending failure when marking a source failure', async () => {
  const entity = new SimpleDbEntitySwapHistory();
  const other = createHistoryItem({
    id: 'other-tx',
    protocol: EProtocolOfExchange.SWAP,
    status: ESwapTxHistoryStatus.PENDING,
  });
  const expected = createHistoryItem({
    id: 'target-tx',
    protocol: EProtocolOfExchange.SWAP,
    status: ESwapTxHistoryStatus.PENDING,
  });
  const otherFailure = {
    ...other,
    status: ESwapTxHistoryStatus.FAILED,
    sourceTxFailed: true as const,
  };
  let stored: ISwapTxHistoryPersistList = {
    histories: [{ ...other, status: ESwapTxHistoryStatus.SUCCESS }, expected],
    pendingWrites: [otherFailure, expected],
  };
  jest.spyOn(entity, 'setRawData').mockImplementation(async (data) => {
    stored = typeof data === 'function' ? await data(stored) : data;
    return stored;
  });

  await entity.markEarnSwapSourceFailed(expected);

  expect(stored.histories[0].status).toBe(ESwapTxHistoryStatus.SUCCESS);
  expect(stored.histories[1]).toMatchObject({ sourceTxFailed: true });
  expect(stored.pendingWrites).toEqual([otherFailure]);
});

it('does not merge failed history for a different token or native flag', async () => {
  for (const token of [
    { ...usdc, contractAddress: '0xother' },
    { ...usdc, isNative: true },
  ]) {
    const entity = new SimpleDbEntitySwapHistory();
    const expected = createHistoryItem({
      id: 'same-tx',
      protocol: EProtocolOfExchange.SWAP,
      status: ESwapTxHistoryStatus.PENDING,
    });
    const other = {
      ...expected,
      baseInfo: { ...expected.baseInfo, fromToken: token },
    };
    let stored: ISwapTxHistoryPersistList = {
      histories: [other],
      pendingWrites: [expected],
    };
    jest.spyOn(entity, 'setRawData').mockImplementation(async (data) => {
      stored = typeof data === 'function' ? await data(stored) : data;
      return stored;
    });
    await expect(
      entity.markEarnSwapSourceFailed(expected),
    ).resolves.toBeUndefined();
    expect(stored.histories[0].sourceTxFailed).toBeUndefined();
    expect(stored.pendingWrites).toHaveLength(1);
  }
});

it('does not let a stale provider poll replace a verified source failure', async () => {
  const entity = new SimpleDbEntitySwapHistory();
  const pending = createHistoryItem({
    id: 'same-tx',
    protocol: EProtocolOfExchange.SWAP,
    status: ESwapTxHistoryStatus.PENDING,
  });
  let stored: ISwapTxHistoryPersistList = {
    histories: [
      { ...pending, status: ESwapTxHistoryStatus.FAILED, sourceTxFailed: true },
    ],
  };
  jest.spyOn(entity, 'getRawData').mockImplementation(async () => stored);
  jest.spyOn(entity, 'setRawData').mockImplementation(async (data) => {
    stored = typeof data === 'function' ? await data(stored) : data;
    return stored;
  });
  await expect(
    entity.updateSwapHistoryItem({
      ...pending,
      status: ESwapTxHistoryStatus.SUCCESS,
    }),
  ).resolves.toMatchObject({
    status: ESwapTxHistoryStatus.FAILED,
    sourceTxFailed: true,
  });
  expect(stored.histories[0]).toMatchObject({
    status: ESwapTxHistoryStatus.FAILED,
    sourceTxFailed: true,
  });
});

it('preserves a verified failure through stale stage, commit and outbox recovery', async () => {
  const entity = new SimpleDbEntitySwapHistory();
  const pending = createHistoryItem({
    id: 'same-tx',
    protocol: EProtocolOfExchange.SWAP,
    status: ESwapTxHistoryStatus.PENDING,
  });
  Reflect.set(entity, 'appStorage', createMemoryStorage(null));
  await entity.setRawData({ histories: [], pendingWrites: [] });
  await entity.stagePendingSwapHistoryItem(pending);
  await entity.markEarnSwapSourceFailed(pending);
  await entity.stagePendingSwapHistoryItem(pending);
  await entity.commitPendingSwapHistoryItem(pending);
  expect((await entity.getRawData())?.histories[0]).toMatchObject({
    status: ESwapTxHistoryStatus.FAILED,
    sourceTxFailed: true,
  });
  expect((await entity.getRawData())?.pendingWrites).toEqual([]);

  await entity.setRawData({
    histories: [pending],
    pendingWrites: [
      { ...pending, status: ESwapTxHistoryStatus.FAILED, sourceTxFailed: true },
    ],
  });
  await entity.recoverPendingSwapHistoryItems();
  expect((await entity.getRawData())?.histories[0]).toMatchObject({
    status: ESwapTxHistoryStatus.FAILED,
    sourceTxFailed: true,
  });
  expect((await entity.getRawData())?.pendingWrites).toEqual([]);

  await entity.setRawData({
    histories: [{ ...pending, status: ESwapTxHistoryStatus.SUCCESS }],
    pendingWrites: [
      { ...pending, status: ESwapTxHistoryStatus.FAILED, sourceTxFailed: true },
    ],
  });
  await entity.recoverPendingSwapHistoryItems();
  expect((await entity.getRawData())?.histories[0].status).toBe(
    ESwapTxHistoryStatus.SUCCESS,
  );
  expect((await entity.getRawData())?.pendingWrites?.[0]).toMatchObject({
    sourceTxFailed: true,
  });
  await entity.stagePendingSwapHistoryItem({
    ...pending,
    status: ESwapTxHistoryStatus.FAILED,
    sourceTxFailed: true,
  });
  expect((await entity.getRawData())?.pendingWrites?.[0]).toMatchObject({
    sourceTxFailed: true,
  });
  await expect(
    entity.updateSwapHistoryItem({
      ...pending,
      status: ESwapTxHistoryStatus.SUCCESS,
    }),
  ).resolves.toMatchObject({
    status: ESwapTxHistoryStatus.FAILED,
    sourceTxFailed: true,
  });
  expect((await entity.getRawData())?.pendingWrites?.[0]).toMatchObject({
    sourceTxFailed: true,
  });

  await entity.setRawData({
    histories: [pending],
    pendingWrites: [
      { ...pending, status: ESwapTxHistoryStatus.FAILED, sourceTxFailed: true },
    ],
  });
  await entity.updateSwapHistoryItem({
    ...pending,
    status: ESwapTxHistoryStatus.SUCCESS,
  });
  expect((await entity.getRawData())?.histories[0]).toMatchObject({
    status: ESwapTxHistoryStatus.FAILED,
    sourceTxFailed: true,
  });
  expect((await entity.getRawData())?.pendingWrites).toEqual([]);
});

it('keeps verified failure evidence within the bounded pending outbox', async () => {
  const entity = new SimpleDbEntitySwapHistory();
  const pending = createHistoryItem({
    id: 'new-tx',
    protocol: EProtocolOfExchange.SWAP,
    status: ESwapTxHistoryStatus.FAILED,
  });
  const failures = Array.from({ length: 300 }, (_, index) => ({
    ...pending,
    txInfo: { ...pending.txInfo, txId: `tx-${index}` },
    sourceTxFailed: true as const,
  }));
  const initial: ISwapTxHistoryPersistList = {
    histories: [],
    pendingWrites: failures,
  };
  jest
    .spyOn(entity, 'setRawData')
    .mockImplementation(async (data) =>
      typeof data === 'function' ? data(initial) : data,
    );
  await expect(
    entity.stagePendingSwapHistoryItem({ ...pending, sourceTxFailed: true }),
  ).rejects.toThrow('Too many unresolved swap history failures');
  await expect(
    entity.stagePendingSwapHistoryItem({
      ...pending,
      status: ESwapTxHistoryStatus.PENDING,
    }),
  ).rejects.toThrow('Swap history outbox is full');
  expect(initial.pendingWrites).toHaveLength(300);
});

describe('guarded swap status persistence', () => {
  async function setupSharedSettlement() {
    const entity = withMemoryStorage(new SimpleDbEntitySwapHistory());
    const order = (orderId: string) => ({
      ...swapPending,
      txInfo: { ...swapPending.txInfo, useOrderId: true, orderId },
    });
    const first = order('cow-1');
    const second = order('cow-2');
    const privateSend = {
      ...swapPending,
      protocol: EProtocolOfExchange.PRIVATE_SEND,
    };
    await entity.setRawData({
      histories: [privateSend, first, second],
      pendingWrites: [first, second],
    });
    return { entity, first, second, privateSend };
  }

  it('matches the order when two orders share the same settlement hash', async () => {
    const { entity, first, second, privateSend } =
      await setupSharedSettlement();
    const updated = {
      ...second,
      txInfo: { ...second.txInfo, txId: 'new-settlement' },
    };
    await entity.updateSwapHistoryItemIfCurrent(
      updated,
      () => true,
      undefined,
      second.txInfo.txId,
    );
    expect(await entity.getRawData()).toMatchObject({
      histories: [privateSend, first, updated],
      pendingWrites: [first],
    });
    await expect(
      entity.updateSwapHistoryItemIfCurrent(
        updated,
        () => true,
        undefined,
        second.txInfo.txId,
      ),
    ).resolves.toBeUndefined();
  });

  it('does not mark another order or private send failed for the same settlement', async () => {
    const { entity, first, second, privateSend } =
      await setupSharedSettlement();
    await entity.markEarnSwapSourceFailed(second);
    expect(await entity.getRawData()).toMatchObject({
      histories: [
        privateSend,
        first,
        { sourceTxFailed: true, status: ESwapTxHistoryStatus.FAILED },
      ],
      pendingWrites: [first],
    });
  });

  it('matches an old deposit only within the source network', async () => {
    const entity = new SimpleDbEntitySwapHistory();
    const otherNetwork = {
      ...swapPending,
      baseInfo: {
        ...swapPending.baseInfo,
        fromToken: { ...swapPending.baseInfo.fromToken, networkId: 'evm--10' },
      },
    };
    let stored = JSON.stringify({
      data: { histories: [otherNetwork, swapPending] },
      updatedAt: 1,
    });
    entity.appStorage = {
      ...entity.appStorage,
      getItem: jest.fn(async () => stored),
      setItem: jest.fn(async (_key, value) => {
        stored = typeof value === 'string' ? value : JSON.stringify(value);
      }),
    };
    const updated = {
      ...swapPending,
      txInfo: { ...swapPending.txInfo, txId: 'new-deposit' },
    };
    await expect(
      entity.updateSwapHistoryItemIfCurrent(
        updated,
        () => true,
        undefined,
        swapPending.txInfo.txId,
      ),
    ).resolves.toEqual(updated);
    expect(JSON.parse(stored).data.histories).toEqual([otherNetwork, updated]);
  });

  it('matches the requested tx when the status response supplies a different txId', async () => {
    const entity = new SimpleDbEntitySwapHistory();
    let stored = JSON.stringify({
      data: { histories: [swapPending] },
      updatedAt: 1,
    });
    entity.appStorage = {
      ...entity.appStorage,
      getItem: jest.fn(async () => stored),
      setItem: jest.fn(async (_key, value) => {
        stored = typeof value === 'string' ? value : JSON.stringify(value);
      }),
    };
    const updated = {
      ...swapPending,
      status: ESwapTxHistoryStatus.SUCCESS,
      txInfo: { ...swapPending.txInfo, txId: 'server-deposit' },
    };
    await expect(
      entity.updateSwapHistoryItemIfCurrent(
        updated,
        () => true,
        undefined,
        swapPending.txInfo.txId,
      ),
    ).resolves.toEqual(updated);
    expect(JSON.parse(stored).data.histories).toEqual([updated]);
  });

  it('rolls back an in-flight write when a replacement invalidates it', async () => {
    const entity = new SimpleDbEntitySwapHistory();
    const original = { histories: [swapPending] };
    let stored = JSON.stringify({ data: original, updatedAt: 1 });
    let signalWrite: () => void = () => {};
    let releaseWrite: () => void = () => {};
    const started = new Promise<void>((resolve) => {
      signalWrite = resolve;
    });
    const resume = new Promise<void>((resolve) => {
      releaseWrite = resolve;
    });
    let writes = 0;
    entity.appStorage = {
      ...entity.appStorage,
      getItem: jest.fn(async () => stored),
      setItem: jest.fn(async (_key, value) => {
        writes += 1;
        stored = typeof value === 'string' ? value : JSON.stringify(value);
        if (writes === 1) {
          signalWrite();
          await resume;
        }
      }),
    };
    let current = true;
    const pending = entity.updateSwapHistoryItemIfCurrent(
      { ...swapPending, status: ESwapTxHistoryStatus.FAILED },
      () => current,
    );
    await started;
    current = false;
    releaseWrite();
    await expect(pending).resolves.toBeUndefined();
    expect(JSON.parse(stored).data).toEqual(original);
    expect(await entity.getRawData()).toEqual(original);
  });
});
// A stock token traded through a non-market channel: isStock is true, but the
// row lives in the limit / private-send surfaces and is hidden from the stock
// Order History list, so a stock "Clear" must not delete it.
const stockPrivateSend = createHistoryItem({
  id: 'stock-private-send',
  protocol: EProtocolOfExchange.PRIVATE_SEND,
  status: ESwapTxHistoryStatus.SUCCESS,
  fromToken: stockToken,
  toToken: usdc,
});
const stockLimit = createHistoryItem({
  id: 'stock-limit',
  protocol: EProtocolOfExchange.LIMIT,
  status: ESwapTxHistoryStatus.SUCCESS,
  fromToken: usdc,
  toToken: stockToken,
});
// Canceling rows are grouped under "Pending" in the list, so a pending clear
// must remove them too.
const stockCanceling = createHistoryItem({
  id: 'stock-canceling',
  protocol: EProtocolOfExchange.STOCK,
  status: ESwapTxHistoryStatus.CANCELING,
  fromToken: stockToken,
  toToken: usdc,
});

async function runDelete(
  histories: ISwapTxHistory[],
  ...args: Parameters<SimpleDbEntitySwapHistory['deleteSwapHistoryItem']>
): Promise<ISwapTxHistory[]> {
  const entity = new SimpleDbEntitySwapHistory();
  jest.spyOn(entity, 'getRawData').mockResolvedValue({ histories });
  let written: ISwapTxHistoryPersistList | undefined;
  jest.spyOn(entity, 'setRawData').mockImplementation(async (dataOrBuilder) => {
    written =
      typeof dataOrBuilder === 'function'
        ? await dataOrBuilder({ histories })
        : dataOrBuilder;
    return written;
  });
  await entity.deleteSwapHistoryItem(...args);
  return written?.histories ?? [];
}

describe('SimpleDbEntitySwapHistory.deleteSwapHistoryItem onlyStock', () => {
  const all = [stockPending, stockSuccess, swapPending, swapSuccess];

  it('onlyStock clears every stock trade and keeps swap/bridge history', async () => {
    const kept = await runDelete(all, undefined, { onlyStock: true });
    expect(kept).toEqual([swapPending, swapSuccess]);
  });

  it('onlyStock + PENDING clears only pending stock, keeps the rest', async () => {
    const kept = await runDelete(all, [ESwapTxHistoryStatus.PENDING], {
      onlyStock: true,
    });
    expect(kept).toEqual([stockSuccess, swapPending, swapSuccess]);
  });

  it('excludeStock stays the mirror: clears swap, keeps every stock trade', async () => {
    const kept = await runDelete(all, undefined, { excludeStock: true });
    expect(kept).toEqual([stockPending, stockSuccess]);
  });

  it('onlyStock + excludeProtocols keeps stock-token limit/private-send rows', async () => {
    // Mirrors the stock Order History guards: only the visible market-stock set
    // is cleared; stock-token limit / private-send rows (hidden on that panel)
    // survive instead of being silently deleted.
    const kept = await runDelete(
      [stockSuccess, stockPrivateSend, stockLimit, swapSuccess],
      undefined,
      {
        onlyStock: true,
        excludeProtocols: [
          EProtocolOfExchange.LIMIT,
          EProtocolOfExchange.PRIVATE_SEND,
        ],
      },
    );
    expect(kept).toEqual([stockPrivateSend, stockLimit, swapSuccess]);
  });

  it('pending clear with [PENDING, CANCELING] also removes canceling stock', async () => {
    const kept = await runDelete(
      [stockPending, stockCanceling, stockSuccess, swapSuccess],
      [ESwapTxHistoryStatus.PENDING, ESwapTxHistoryStatus.CANCELING],
      { onlyStock: true },
    );
    expect(kept).toEqual([stockSuccess, swapSuccess]);
  });
});

describe('SimpleDbEntitySwapHistory.repairSwapHistoryNetworkInfo', () => {
  it('does not write complete history rows', async () => {
    const history = createHistoryItem({
      id: 'complete',
      protocol: EProtocolOfExchange.SWAP,
      status: ESwapTxHistoryStatus.SUCCESS,
      fromToken: dynamicToken,
      toToken: dynamicToken,
    });
    history.baseInfo.fromNetwork = {
      networkId: dynamicNetwork.id,
      name: dynamicNetwork.name,
      symbol: dynamicNetwork.symbol,
    };
    history.baseInfo.toNetwork = history.baseInfo.fromNetwork;
    const entity = new SimpleDbEntitySwapHistory();
    jest
      .spyOn(entity, 'getRawData')
      .mockResolvedValue({ histories: [history] });
    const setRawData = jest.spyOn(entity, 'setRawData');

    const result = await entity.repairSwapHistoryNetworkInfo([dynamicNetwork]);

    expect(result).toEqual({ histories: [history], changed: false });
    expect(setRawData).not.toHaveBeenCalled();
  });

  it('repairs the current locked blob and preserves concurrent rows', async () => {
    const legacy = createHistoryItem({
      id: 'legacy',
      protocol: EProtocolOfExchange.SWAP,
      status: ESwapTxHistoryStatus.PENDING,
      fromToken: dynamicToken,
      toToken: dynamicToken,
    });
    legacy.baseInfo.fromNetwork = {
      networkId: '',
      name: '',
      symbol: '',
    };
    legacy.baseInfo.toNetwork = legacy.baseInfo.fromNetwork;
    const concurrent = createHistoryItem({
      id: 'concurrent',
      protocol: EProtocolOfExchange.SWAP,
      status: ESwapTxHistoryStatus.SUCCESS,
    });
    concurrent.baseInfo.fromNetwork = {
      networkId: baseToken.networkId,
      name: 'Ethereum',
      symbol: 'ETH',
    };
    concurrent.baseInfo.toNetwork = concurrent.baseInfo.fromNetwork;

    const entity = new SimpleDbEntitySwapHistory();
    jest.spyOn(entity, 'getRawData').mockResolvedValue({ histories: [legacy] });
    let writtenData: ISwapTxHistoryPersistList | undefined;
    const setRawData = jest
      .spyOn(entity, 'setRawData')
      .mockImplementation(async (dataOrBuilder) => {
        expect(typeof dataOrBuilder).toBe('function');
        if (typeof dataOrBuilder !== 'function') {
          return dataOrBuilder;
        }
        writtenData = await dataOrBuilder({
          histories: [legacy, concurrent],
          previewReadSeeded: true,
        });
        return writtenData;
      });

    const result = await entity.repairSwapHistoryNetworkInfo([dynamicNetwork]);

    expect(setRawData).toHaveBeenCalledTimes(1);
    expect(writtenData?.previewReadSeeded).toBe(true);
    expect(result.changed).toBe(true);
    expect(result.histories).toHaveLength(2);
    expect(result.histories[0].baseInfo.fromNetwork).toMatchObject({
      networkId: dynamicNetwork.id,
      name: dynamicNetwork.name,
      symbol: dynamicNetwork.symbol,
    });
    expect(result.histories[1]).toBe(concurrent);
  });
});

async function runUpdate(
  data: ISwapTxHistoryPersistList,
  ...args: Parameters<SimpleDbEntitySwapHistory['updateSwapHistoryItem']>
): Promise<ISwapTxHistoryPersistList | null> {
  const entity = new SimpleDbEntitySwapHistory();
  jest.spyOn(entity, 'getRawData').mockResolvedValue(data);
  let written: ISwapTxHistoryPersistList | undefined;
  jest.spyOn(entity, 'setRawData').mockImplementation(async (dataOrBuilder) => {
    written =
      typeof dataOrBuilder === 'function'
        ? await dataOrBuilder(data)
        : dataOrBuilder;
    return written;
  });
  await entity.updateSwapHistoryItem(...args);
  return written ?? null;
}

describe('SimpleDbEntitySwapHistory durable mutations', () => {
  const resolved: ISwapTxHistory = {
    ...swapPending,
    status: ESwapTxHistoryStatus.SUCCESS,
  };

  it('replaces the stored row in place', async () => {
    const written = await runUpdate(
      { histories: [swapPending, swapSuccess] },
      resolved,
    );
    expect(written?.histories).toEqual([resolved, swapSuccess]);
  });

  it('updates only the matching private send funding transaction and source account', async () => {
    const source = createHistoryItem({
      id: 'shared-deposit',
      protocol: EProtocolOfExchange.PRIVATE_SEND,
      status: ESwapTxHistoryStatus.PENDING,
    });
    source.accountInfo.sender.accountId = 'test-account';
    const otherAccount: ISwapTxHistory = {
      ...source,
      accountInfo: {
        ...source.accountInfo,
        sender: { ...source.accountInfo.sender, accountId: 'other-account' },
      },
    };
    const otherNetwork: ISwapTxHistory = {
      ...source,
      accountInfo: {
        ...source.accountInfo,
        sender: { ...source.accountInfo.sender, networkId: 'evm--10' },
      },
    };
    const otherDeposit: ISwapTxHistory = {
      ...source,
      txInfo: { ...source.txInfo, txId: 'other-deposit' },
    };
    const updated = {
      ...source,
      baseInfo: { ...source.baseInfo, fromAmount: '1.1' },
    };

    const written = await runUpdate(
      { histories: [otherAccount, otherNetwork, otherDeposit, source] },
      updated,
    );
    expect(written?.histories).toEqual([
      otherAccount,
      otherNetwork,
      otherDeposit,
      updated,
    ]);
  });

  it.each(['SwapQuickeXPrivateSend', 'SwapRocketXPrivateSend'])(
    'preserves fees learned after the status snapshot for %s',
    async (provider) => {
      const stale = createHistoryItem({
        id: 'private-send-fees',
        protocol: EProtocolOfExchange.PRIVATE_SEND,
        status: ESwapTxHistoryStatus.PENDING,
      });
      stale.swapInfo.provider = { provider, providerName: provider };
      const latest = {
        ...stale,
        txInfo: {
          ...stale.txInfo,
          gasFeeInNative: '0.000004020049614',
          gasFeeFiatValue: '0.00939618256429062',
        },
      };
      const written = await runUpdate({ histories: [latest] }, stale);

      expect(written?.histories[0].txInfo).toEqual(latest.txInfo);
    },
  );

  it('uses the latest fees inside the storage mutation when a detail update races the snapshot read', async () => {
    const stale = createHistoryItem({
      id: 'private-send-fee-race',
      protocol: EProtocolOfExchange.PRIVATE_SEND,
      status: ESwapTxHistoryStatus.PENDING,
    });
    const latest = {
      ...stale,
      txInfo: {
        ...stale.txInfo,
        gasFeeInNative: '0.000004',
        gasFeeFiatValue: '0.01',
      },
    };
    const entity = new SimpleDbEntitySwapHistory();
    jest.spyOn(entity, 'getRawData').mockResolvedValue({ histories: [stale] });
    let stored: ISwapTxHistoryPersistList = { histories: [latest] };
    jest
      .spyOn(entity, 'setRawData')
      .mockImplementation(async (dataOrBuilder) => {
        stored =
          typeof dataOrBuilder === 'function'
            ? await dataOrBuilder(stored)
            : dataOrBuilder;
        return stored;
      });

    const result = await entity.updateSwapHistoryItem(stale);
    expect(stored.histories[0].txInfo).toEqual(latest.txInfo);
    expect(result).toEqual(stored.histories[0]);
  });

  it('accepts authoritative zero fees instead of retaining an earlier estimate', async () => {
    const latest = createHistoryItem({
      id: 'private-send-zero',
      protocol: EProtocolOfExchange.PRIVATE_SEND,
      status: ESwapTxHistoryStatus.PENDING,
    });
    latest.txInfo.gasFeeInNative = '0.001';
    latest.txInfo.gasFeeFiatValue = '2';
    const written = await runUpdate(
      { histories: [latest] },
      latest,
      undefined,
      { gasFeeInNative: '0', gasFeeFiatValue: '0' },
    );
    expect(written?.histories[0].txInfo).toEqual({
      ...latest.txInfo,
      gasFeeInNative: '0',
      gasFeeFiatValue: '0',
    });
  });

  it('keeps confirmed fees when an old estimated snapshot has no new fee in its status response', async () => {
    const stale = createHistoryItem({
      id: 'private-send-estimate',
      protocol: EProtocolOfExchange.PRIVATE_SEND,
      status: ESwapTxHistoryStatus.PENDING,
    });
    stale.txInfo.gasFeeInNative = '0.000004583250252';
    stale.txInfo.gasFeeFiatValue = '0.01071256831150716';
    const latest = {
      ...stale,
      txInfo: {
        ...stale.txInfo,
        gasFeeInNative: '0.000004020049614',
        gasFeeFiatValue: '0.00939618256429062',
      },
    };
    const written = await runUpdate(
      { histories: [latest] },
      stale,
      undefined,
      {},
    );
    expect(written?.histories[0].txInfo).toEqual(latest.txInfo);
  });

  it('does not carry a fee across deposit transaction replacement', async () => {
    const latest = createHistoryItem({
      id: 'old-deposit',
      protocol: EProtocolOfExchange.PRIVATE_SEND,
      status: ESwapTxHistoryStatus.PENDING,
    });
    latest.txInfo.gasFeeInNative = '0.001';
    const incoming = {
      ...latest,
      txInfo: {
        ...latest.txInfo,
        txId: 'new-deposit',
        gasFeeInNative: undefined,
      },
    };
    const written = await runUpdate(
      { histories: [latest] },
      incoming,
      'old-deposit',
    );
    expect(written?.histories[0].txInfo.gasFeeInNative).toBeUndefined();
  });

  it('does not preserve a fiat fee in a different denomination', async () => {
    const latest = createHistoryItem({
      id: 'private-send-currency',
      protocol: EProtocolOfExchange.PRIVATE_SEND,
      status: ESwapTxHistoryStatus.PENDING,
    });
    latest.currencyId = 'usd';
    latest.txInfo.gasFeeInNative = '0.001';
    latest.txInfo.gasFeeFiatValue = '2';
    const incoming = {
      ...latest,
      currencyId: 'eur',
      txInfo: {
        ...latest.txInfo,
        gasFeeInNative: undefined,
        gasFeeFiatValue: undefined,
      },
    };
    const written = await runUpdate({ histories: [latest] }, incoming);
    expect(written?.histories[0].txInfo.gasFeeInNative).toBe('0.001');
    expect(written?.histories[0].txInfo.gasFeeFiatValue).toBeUndefined();
  });

  it('promotes a durably staged pending write', async () => {
    const written = await runUpdate(
      { histories: [swapSuccess], pendingWrites: [swapPending] },
      resolved,
    );
    expect(written).toEqual({
      histories: [resolved, swapSuccess],
      pendingWrites: [],
    });
  });

  it('leaves a cleared row deleted when a late status update arrives', async () => {
    const written = await runUpdate({ histories: [swapSuccess] }, resolved);
    expect(written).toBeNull();
  });

  it('does not revive a staged row when deletion races its status update', async () => {
    const entity = new SimpleDbEntitySwapHistory();
    let stored: ISwapTxHistoryPersistList = {
      histories: [],
      pendingWrites: [swapPending],
    };
    jest.spyOn(entity, 'getRawData').mockImplementation(async () => stored);
    jest
      .spyOn(entity, 'setRawData')
      .mockImplementation(async (dataOrBuilder) => {
        stored =
          typeof dataOrBuilder === 'function'
            ? await dataOrBuilder(stored)
            : dataOrBuilder;
        return stored;
      });

    const deletion = entity.deleteOneSwapHistory({
      txId: resolved.txInfo.txId,
    });
    const update = entity.updateSwapHistoryItem(resolved);
    await Promise.all([deletion, update]);

    expect(stored).toEqual({ histories: [], pendingWrites: [] });
  });

  it('does not commit a staged write after that stage is deleted', async () => {
    const entity = new SimpleDbEntitySwapHistory();
    let stored: ISwapTxHistoryPersistList = {
      histories: [],
      pendingWrites: [swapPending],
    };
    jest.spyOn(entity, 'getRawData').mockImplementation(async () => stored);
    jest
      .spyOn(entity, 'setRawData')
      .mockImplementation(async (dataOrBuilder) => {
        stored =
          typeof dataOrBuilder === 'function'
            ? await dataOrBuilder(stored)
            : dataOrBuilder;
        return stored;
      });

    await entity.deleteOneSwapHistory({ txId: swapPending.txInfo.txId });
    await entity.commitPendingSwapHistoryItem(swapPending);

    expect(stored).toEqual({ histories: [], pendingWrites: [] });
  });

  it('recovers staged pending writes after a runtime restart', async () => {
    const entity = new SimpleDbEntitySwapHistory();
    Reflect.set(entity, 'appStorage', createMemoryStorage(null));
    await entity.setRawData({
      histories: [swapSuccess],
      pendingWrites: [swapPending],
    });
    await expect(entity.recoverPendingSwapHistoryItems()).resolves.toBe(1);
    expect(await entity.getRawData()).toEqual({
      histories: [swapPending, swapSuccess],
      pendingWrites: [],
    });
  });

  it('avoids repeated writes for unresolved failures while recovering other entries', async () => {
    const entity = new SimpleDbEntitySwapHistory();
    const storage = createMemoryStorage(null);
    Reflect.set(entity, 'appStorage', storage);
    const success = { ...swapPending, status: ESwapTxHistoryStatus.SUCCESS };
    const failed = {
      ...swapPending,
      status: ESwapTxHistoryStatus.FAILED,
      sourceTxFailed: true as const,
    };
    await entity.setRawData({ histories: [success], pendingWrites: [failed] });
    storage.setItem.mockClear();
    await expect(entity.recoverPendingSwapHistoryItems()).resolves.toBe(0);
    await expect(entity.recoverPendingSwapHistoryItems()).resolves.toBe(0);
    expect(storage.setItem).not.toHaveBeenCalled();
    expect(await entity.getRawData()).toEqual({
      histories: [success],
      pendingWrites: [failed],
    });

    await entity.setRawData({
      histories: [success],
      pendingWrites: [failed, swapSuccess],
    });
    storage.setItem.mockClear();
    await expect(entity.recoverPendingSwapHistoryItems()).resolves.toBe(1);
    expect(storage.setItem).toHaveBeenCalledTimes(1);
    expect(await entity.getRawData()).toEqual({
      histories: [swapSuccess, success],
      pendingWrites: [failed],
    });
    await expect(entity.recoverPendingSwapHistoryItems()).resolves.toBe(0);
    expect(storage.setItem).toHaveBeenCalledTimes(1);
  });
});
