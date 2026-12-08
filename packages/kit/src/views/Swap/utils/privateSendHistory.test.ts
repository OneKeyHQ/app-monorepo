import { OneKeyLocalError } from '@onekeyhq/shared/src/errors';
import type { IPrivateSendHistorySource } from '@onekeyhq/shared/src/utils/swapHistoryUtils';
import type { IAccountHistoryTx } from '@onekeyhq/shared/types/history';
import { EOnChainHistoryTxType } from '@onekeyhq/shared/types/history';
import type { ISwapTxHistory } from '@onekeyhq/shared/types/swap/types';
import {
  EProtocolOfExchange,
  ESwapTxHistoryStatus,
} from '@onekeyhq/shared/types/swap/types';
import {
  EDecodedTxActionType,
  EDecodedTxStatus,
} from '@onekeyhq/shared/types/tx';

import {
  matchesPrivateSendHistoryDetail,
  maybeOpenPrivateSendHistoryDetail,
} from './privateSendHistory';

const mockGetSwapHistory = jest.fn<
  Promise<ISwapTxHistory | undefined>,
  [IPrivateSendHistorySource]
>();
const mockFetchOrderDetail = jest.fn<
  Promise<ISwapTxHistory>,
  [{ item: ISwapTxHistory }]
>();
const mockUpdateSwapHistory = jest.fn<
  Promise<void>,
  [ISwapTxHistory, { shouldShowToast: boolean }]
>();
const mockAddSwapHistory = jest.fn<
  Promise<{ durable: boolean }>,
  [ISwapTxHistory]
>();
const mockGetLocalHistory = jest.fn<
  Promise<IAccountHistoryTx | undefined>,
  [{ accountId: string; networkId: string; historyId: string }]
>();

jest.mock('@onekeyhq/kit/src/background/instance/backgroundApiProxy', () => ({
  __esModule: true,
  default: {
    serviceHistory: {
      getLocalHistoryTxById: (
        ...args: Parameters<typeof mockGetLocalHistory>
      ) => mockGetLocalHistory(...args),
    },
    serviceSwap: {
      addSwapHistoryItem: (item: ISwapTxHistory) => mockAddSwapHistory(item),
      getPrivateSendSwapHistory: (params: IPrivateSendHistorySource) =>
        mockGetSwapHistory(params),
      fetchPrivateSendOrderDetailHistoryItem: (params: {
        item: ISwapTxHistory;
      }) => mockFetchOrderDetail(params),
      updateSwapHistoryItem: (
        item: ISwapTxHistory,
        options: { shouldShowToast: boolean },
      ) => mockUpdateSwapHistory(item, options),
    },
    serviceToken: {
      getNativeTokenAddress: jest.fn().mockResolvedValue(''),
      fetchTokensDetails: jest.fn().mockResolvedValue([]),
    },
  },
}));

const nativeToken = {
  networkId: 'evm--1',
  address: '',
  name: 'Ethereum',
  symbol: 'ETH',
  decimals: 18,
  isNative: true,
};
const network = {
  id: nativeToken.networkId,
  name: nativeToken.name,
  symbol: nativeToken.symbol,
  logoURI: 'eth-icon',
};

function createHistory(provider = 'SwapQuickeXPrivateSend'): ISwapTxHistory {
  const token = { ...nativeToken, contractAddress: '' };
  return {
    protocol: EProtocolOfExchange.PRIVATE_SEND,
    status: ESwapTxHistoryStatus.PENDING,
    currency: '$',
    currencyId: 'usd',
    accountInfo: {
      sender: { accountId: 'account-id', networkId: nativeToken.networkId },
      receiver: { networkId: nativeToken.networkId },
    },
    baseInfo: {
      fromToken: token,
      toToken: token,
      fromAmount: '1',
      toAmount: '1',
    },
    txInfo: {
      txId: 'deposit-tx',
      sender: 'sender',
      receiver: 'receiver',
      gasFeeInNative: '0.000006086783724',
      gasFeeFiatValue: '0.01423376113506228',
    },
    swapInfo: {
      provider: { provider, providerName: provider },
      orderId: 'private-order',
      instantRate: '1',
    },
    date: { created: 1, updated: 1 },
  };
}

function createWalletHistory(
  overrides: Partial<IAccountHistoryTx['decodedTx']> = {},
  isLocalCreated?: boolean,
): IAccountHistoryTx {
  return {
    id: 'history-id',
    isLocalCreated,
    decodedTx: {
      txid: 'deposit-tx',
      owner: 'sender',
      signer: 'sender',
      accountId: 'account-id',
      networkId: nativeToken.networkId,
      nonce: 0,
      status: EDecodedTxStatus.Confirmed,
      actions: [],
      extraInfo: null,
      totalFeeInNative: '0.000004505955972000',
      totalFeeFiatValue: '0.01053704286184284',
      payload: {
        type: EOnChainHistoryTxType.PrivateSend,
        value: '1',
        label: 'Private Send',
        privateSend: { originalRecipient: 'receiver' },
      },
      ...overrides,
    },
  };
}

async function openDetail(
  historyTx: IAccountHistoryTx,
  currencySymbol = '$',
  tokenInfo = nativeToken,
) {
  type IPushModal = Parameters<
    typeof maybeOpenPrivateSendHistoryDetail
  >[0]['navigation']['pushModal'];
  const pushModal = jest.fn<ReturnType<IPushModal>, Parameters<IPushModal>>();
  await expect(
    maybeOpenPrivateSendHistoryDetail({
      historyTx,
      navigation: { pushModal },
      network: {
        ...network,
        id: tokenInfo.networkId,
        symbol: tokenInfo.symbol,
      },
      tokenInfo,
      currencySymbol,
    }),
  ).resolves.toBe(true);
  expect(pushModal).toHaveBeenCalledTimes(1);
  const item = pushModal.mock.calls[0][1].params.txHistoryList?.[0];
  if (!item) {
    throw new OneKeyLocalError('Private Send detail did not receive a history');
  }
  return item;
}

describe('Private Send order identity in an open detail', () => {
  it('accepts a replacement only for the same payer, chain and provider order', () => {
    const snapshot = createHistory();
    snapshot.txInfo = {
      ...snapshot.txInfo,
      useOrderId: true,
      orderId: snapshot.swapInfo.orderId,
    };
    const replacement = {
      ...snapshot,
      txInfo: { ...snapshot.txInfo, txId: 'replacement-tx' },
    };
    expect(matchesPrivateSendHistoryDetail(replacement, snapshot)).toBe(true);

    const { sender, receiver } = replacement.accountInfo;
    for (const otherSender of [
      { ...sender, accountId: 'other-account' },
      { ...sender, networkId: 'evm--10' },
    ]) {
      expect(
        matchesPrivateSendHistoryDetail(
          { ...replacement, accountInfo: { sender: otherSender, receiver } },
          snapshot,
        ),
      ).toBe(false);
    }
    expect(
      matchesPrivateSendHistoryDetail(
        { ...replacement, swapInfo: createHistory('OtherProvider').swapInfo },
        snapshot,
      ),
    ).toBe(false);
    expect(
      matchesPrivateSendHistoryDetail(
        {
          ...replacement,
          txInfo: { ...replacement.txInfo, useOrderId: false },
        },
        snapshot,
      ),
    ).toBe(false);
  });
});

describe('Private Send wallet history replay', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockGetSwapHistory.mockResolvedValue(createHistory());
    mockFetchOrderDetail.mockImplementation(async ({ item }) => item);
    mockAddSwapHistory.mockResolvedValue({ durable: true });
    mockGetLocalHistory.mockResolvedValue(undefined);
  });

  it('opens the stored order for the linked replacement without rewriting history', async () => {
    const previous = {
      ...createWalletHistory({ status: EDecodedTxStatus.Dropped }),
      replacedNextId: 'replacement-history',
    };
    const next = {
      ...createWalletHistory({ txid: 'replacement-tx', payload: undefined }),
      id: previous.replacedNextId,
      replacedPrevId: previous.id,
    };
    const stored = createHistory();
    stored.status = ESwapTxHistoryStatus.SUCCESS;
    stored.txInfo.txId = next.decodedTx.txid;
    mockGetLocalHistory.mockResolvedValueOnce(next);
    mockGetSwapHistory.mockResolvedValueOnce(stored);

    await expect(openDetail(previous)).resolves.toEqual(stored);
    expect(mockGetLocalHistory).toHaveBeenCalledWith({
      accountId: 'account-id',
      networkId: nativeToken.networkId,
      historyId: next.id,
    });
    expect(mockGetSwapHistory).toHaveBeenCalledTimes(1);
    expect(mockGetSwapHistory).toHaveBeenCalledWith({
      accountId: 'account-id',
      networkId: nativeToken.networkId,
      txId: next.decodedTx.txid,
    });
    expect(mockFetchOrderDetail).not.toHaveBeenCalled();
    expect(mockAddSwapHistory).not.toHaveBeenCalled();
    expect(mockUpdateSwapHistory).not.toHaveBeenCalled();
  });

  it('does not insert a dropped payment with an unverified replacement', async () => {
    const previous = {
      ...createWalletHistory({ status: EDecodedTxStatus.Dropped }),
      replacedNextId: 'replacement-history',
    };
    mockGetLocalHistory.mockResolvedValueOnce({
      ...createWalletHistory({
        accountId: 'other-account',
        txid: 'replacement-tx',
      }),
      id: previous.replacedNextId,
      replacedPrevId: previous.id,
    });
    mockGetSwapHistory.mockResolvedValueOnce(undefined);

    const detail = await openDetail(previous);
    expect(detail.txInfo.txId).toBe(previous.decodedTx.txid);
    expect(detail.status).toBe(ESwapTxHistoryStatus.FAILED);
    expect(mockGetSwapHistory).toHaveBeenCalledTimes(1);
    expect(mockFetchOrderDetail).not.toHaveBeenCalled();
    expect(mockAddSwapHistory).not.toHaveBeenCalled();
    expect(mockUpdateSwapHistory).not.toHaveBeenCalled();
  });

  it.each([
    { isLocalCreated: true, receiver: 'receiver' },
    { isLocalCreated: false, receiver: 'cached-recipient' },
  ])(
    'uses the recorded wallet recipient on replay when locally created ($isLocalCreated)',
    async ({ isLocalCreated, receiver }) => {
      const cached = createHistory();
      cached.txInfo.receiver = 'cached-recipient';
      mockGetSwapHistory.mockResolvedValue(cached);
      const history = { ...createWalletHistory(), isLocalCreated };

      await expect(openDetail(history)).resolves.toMatchObject({
        txInfo: { receiver },
      });
    },
  );

  it.each(
    ['SwapQuickeXPrivateSend', 'SwapRocketXPrivateSend'].flatMap((provider) =>
      [EDecodedTxStatus.Confirmed, EDecodedTxStatus.Failed].map((status) => ({
        provider,
        status,
      })),
    ),
  )(
    'replaces the estimate with paid fees for $provider ($status) without completing the provider order',
    async ({ provider, status }) => {
      mockGetSwapHistory.mockResolvedValue(createHistory(provider));
      const walletHistory = createWalletHistory({ status });
      const item = await openDetail(walletHistory);
      expect(item.txInfo.gasFeeInNative).toBe(
        walletHistory.decodedTx.totalFeeInNative,
      );
      expect(item.txInfo.gasFeeFiatValue).toBe(
        walletHistory.decodedTx.totalFeeFiatValue,
      );
      expect(item.status).toBe(ESwapTxHistoryStatus.PENDING);
      expect(mockUpdateSwapHistory).toHaveBeenCalledWith(item, {
        shouldShowToast: false,
      });
    },
  );

  it.each(['0', '-0.001'])(
    'accepts a finite confirmed fee of %s',
    async (fee) => {
      const item = await openDetail(
        createWalletHistory({ totalFeeInNative: fee, totalFeeFiatValue: fee }),
      );
      expect(item.txInfo.gasFeeInNative).toBe(fee);
      expect(item.txInfo.gasFeeFiatValue).toBe(fee);
    },
  );

  it.each([undefined, 'NaN', 'Infinity'])(
    'keeps the known fee when the confirmed replay contains %s',
    async (fee) => {
      const item = await openDetail(
        createWalletHistory({ totalFeeInNative: fee, totalFeeFiatValue: fee }),
      );
      expect(item.txInfo).toEqual(createHistory().txInfo);
    },
  );

  it('does not replace a known zero fee with a pending estimate', async () => {
    const stored = createHistory();
    stored.txInfo.gasFeeInNative = '0';
    stored.txInfo.gasFeeFiatValue = '0';
    mockGetSwapHistory.mockResolvedValue(stored);
    const item = await openDetail(
      createWalletHistory({ status: EDecodedTxStatus.Pending }),
    );
    expect(item.txInfo).toEqual(stored.txInfo);
  });

  it('fills missing fees before confirmation', async () => {
    const stored = createHistory();
    stored.txInfo.gasFeeInNative = undefined;
    stored.txInfo.gasFeeFiatValue = undefined;
    mockGetSwapHistory.mockResolvedValue(stored);
    const history = createWalletHistory({ status: EDecodedTxStatus.Pending });
    const item = await openDetail(history);
    expect(item.txInfo.gasFeeInNative).toBe(history.decodedTx.totalFeeInNative);
    expect(item.txInfo.gasFeeFiatValue).toBe(
      history.decodedTx.totalFeeFiatValue,
    );
  });

  it('keeps the stored fiat denomination when replaying another currency', async () => {
    const item = await openDetail(createWalletHistory(), '€');
    expect(item.txInfo.gasFeeInNative).toBe(
      createWalletHistory().decodedTx.totalFeeInNative,
    );
    expect(item.txInfo.gasFeeFiatValue).toBe(
      createHistory().txInfo.gasFeeFiatValue,
    );
    expect(item.currencyId).toBe('usd');
  });

  it.each(['1.10000568', undefined])(
    'repairs a BTC order replay with cached gross inputs (raw net amount: %s)',
    async (utxoNetAmount) => {
      const btc = {
        ...nativeToken,
        networkId: 'btc--0',
        name: 'Bitcoin',
        symbol: 'BTC',
        decimals: 8,
      };
      const input = {
        from: 'wallet-input',
        to: '',
        tokenIdOnNetwork: '',
        name: 'Bitcoin',
        icon: 'btc-icon',
        symbol: 'BTC',
        isNative: true,
        isOwn: true,
        amount: '303.70841663',
        price: '75600',
      };
      const stored = createHistory();
      stored.baseInfo.fromToken = { ...btc, contractAddress: '' };
      stored.accountInfo.sender.networkId = btc.networkId;
      stored.baseInfo.fromAmount = input.amount;
      stored.ctx = { privateSendDisplayTransfers: [input] };
      mockGetSwapHistory.mockResolvedValue(stored);
      mockFetchOrderDetail.mockImplementation(async ({ item }) => ({
        ...item,
        status: ESwapTxHistoryStatus.SUCCESS,
        baseInfo: { ...item.baseInfo, fromAmount: '1.1', toAmount: '1.09' },
      }));

      const item = await openDetail(
        createWalletHistory(
          {
            networkId: btc.networkId,
            isFinal: true,
            nativeAmount: '1.10000568',
            utxoNetAmount,
            totalFeeInNative: '0.00000568',
            actions: [
              {
                type: EDecodedTxActionType.ASSET_TRANSFER,
                assetTransfer: {
                  from: input.from,
                  to: 'provider-deposit',
                  sends: [input],
                  receives: [
                    { ...input, to: 'wallet-change', amount: '302.60841095' },
                    {
                      ...input,
                      to: 'provider-deposit',
                      amount: '1.1',
                      isOwn: false,
                    },
                  ],
                },
              },
            ],
          },
          false,
        ),
        '$',
        btc,
      );

      expect(item.ctx).toMatchObject({
        privateSendDisplayTransfers: [{ ...input, amount: '1.1' }],
      });
      expect(item.status).toBe(ESwapTxHistoryStatus.SUCCESS);
      expect(item.baseInfo.fromAmount).toBe('1.1');
      expect(item.baseInfo.toAmount).toBe('1.09');
      expect(item.txInfo.gasFeeInNative).toBe('0.00000568');
      expect(mockFetchOrderDetail).toHaveBeenCalledWith({
        item: expect.objectContaining({
          baseInfo: expect.objectContaining({ fromAmount: '1.1' }),
        }),
      });
      expect(mockUpdateSwapHistory).toHaveBeenCalledWith(item, {
        shouldShowToast: false,
      });
    },
  );

  it('does not open or update another account’s cached private send for an ordinary row', async () => {
    const historyTx = createWalletHistory({
      accountId: 'mismatched-account',
      networkId: 'btc--0',
      payload: undefined,
    });
    const stored = createHistory();
    stored.accountInfo.sender.networkId = historyTx.decodedTx.networkId;
    mockGetSwapHistory.mockResolvedValue(stored);
    const pushModal = jest.fn();
    await expect(
      maybeOpenPrivateSendHistoryDetail({
        historyTx,
        navigation: { pushModal },
      }),
    ).resolves.toBe(false);
    expect(mockGetSwapHistory).toHaveBeenCalledWith({
      txId: historyTx.decodedTx.txid,
      accountId: historyTx.decodedTx.accountId,
      networkId: historyTx.decodedTx.networkId,
    });
    expect(pushModal).not.toHaveBeenCalled();
    expect(mockFetchOrderDetail).not.toHaveBeenCalled();
    expect(mockUpdateSwapHistory).not.toHaveBeenCalled();
  });

  it.each([undefined, '0'])(
    'preserves cached BTC payments without an indexed net amount (%s)',
    async (utxoNetAmount) => {
      const btc = {
        ...nativeToken,
        networkId: 'btc--0',
        symbol: 'BTC',
        decimals: 8,
      };
      const input = {
        from: 'wallet-input',
        to: '',
        tokenIdOnNetwork: '',
        name: 'Bitcoin',
        symbol: 'BTC',
        icon: 'btc-icon',
        isOwn: true,
        isNative: true,
        amount: '303.7084',
      };
      const stored = createHistory();
      stored.accountInfo.sender.networkId = btc.networkId;
      stored.baseInfo.fromToken = { ...btc, contractAddress: '' };
      stored.baseInfo.fromAmount = '1.1';
      stored.ctx = {
        privateSendDisplayTransfers: [{ ...input, amount: '1.1' }],
      };
      mockGetSwapHistory.mockResolvedValue(stored);

      const item = await openDetail(
        createWalletHistory({
          networkId: btc.networkId,
          isFinal: true,
          nativeAmount: '303.7084',
          utxoNetAmount,
          actions: [
            {
              type: EDecodedTxActionType.ASSET_TRANSFER,
              assetTransfer: {
                from: input.from,
                to: 'provider-deposit',
                sends: [input],
                receives: [],
              },
            },
          ],
        }),
        '$',
        btc,
      );

      expect(item.baseInfo.fromAmount).toBe('1.1');
      expect(item.ctx).toEqual(stored.ctx);
    },
  );
});
