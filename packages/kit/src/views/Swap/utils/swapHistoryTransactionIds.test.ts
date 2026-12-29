import type { ISwapTxHistory } from '@onekeyhq/shared/types/swap/types';
import {
  EProtocolOfExchange,
  ESwapCrossChainStatus,
  ESwapTxHistoryStatus,
} from '@onekeyhq/shared/types/swap/types';

import { getSwapHistoryTransactionIdRows } from './swapHistoryTransactionIds';

function createHistory({
  provider = 'Swap1inch',
  protocol = EProtocolOfExchange.SWAP,
  status = ESwapTxHistoryStatus.PENDING,
  fromNetworkId = 'evm--1',
  toNetworkId = 'evm--1',
  txId = '0xsource',
  receiverTransactionId,
  swapOrderHash,
  crossChainStatus,
}: {
  provider?: string;
  protocol?: EProtocolOfExchange;
  status?: ESwapTxHistoryStatus;
  fromNetworkId?: string;
  toNetworkId?: string;
  txId?: string | null;
  receiverTransactionId?: string;
  swapOrderHash?: ISwapTxHistory['swapOrderHash'];
  crossChainStatus?: ESwapCrossChainStatus;
} = {}): ISwapTxHistory {
  return {
    protocol,
    status,
    crossChainStatus,
    swapOrderHash,
    baseInfo: {
      fromToken: { networkId: fromNetworkId },
      toToken: { networkId: toNetworkId },
      fromAmount: '1',
      toAmount: '1',
    },
    txInfo: {
      txId: txId ?? undefined,
      receiverTransactionId,
      sender: '0xsender',
      receiver: '0xreceiver',
    },
    swapInfo: {
      instantRate: '1',
      provider: { provider },
    },
  } as ISwapTxHistory;
}

describe('getSwapHistoryTransactionIdRows', () => {
  it('shows the explorer link on the hash row for an ordinary single-hash swap', () => {
    expect(getSwapHistoryTransactionIdRows(createHistory())).toEqual([
      {
        kind: 'transaction',
        transactionId: '0xsource',
        networkId: 'evm--1',
        showExplorer: true,
      },
    ]);
  });

  it('shows the explorer link on the stock transaction hash row', () => {
    expect(
      getSwapHistoryTransactionIdRows(
        createHistory({ protocol: EProtocolOfExchange.STOCK }),
      ),
    ).toEqual([
      {
        kind: 'transaction',
        transactionId: '0xsource',
        networkId: 'evm--1',
        showExplorer: true,
      },
    ]);
  });

  it('uses the target network for a stock order with only a target hash', () => {
    expect(
      getSwapHistoryTransactionIdRows(
        createHistory({
          protocol: EProtocolOfExchange.STOCK,
          fromNetworkId: 'evm--56',
          toNetworkId: 'evm--1',
          txId: null,
          receiverTransactionId: '0xtarget',
        }),
      ),
    ).toEqual([
      {
        kind: 'transaction',
        transactionId: '0xtarget',
        networkId: 'evm--1',
        showExplorer: true,
      },
    ]);
  });

  it('does not render a stock transaction row without a hash', () => {
    expect(
      getSwapHistoryTransactionIdRows(
        createHistory({ protocol: EProtocolOfExchange.STOCK, txId: null }),
      ),
    ).toEqual([]);
  });

  it('renders pending sent and received rows for a known same-chain provider', () => {
    expect(
      getSwapHistoryTransactionIdRows(
        createHistory({ provider: 'SwapHifiSwap' }),
      ),
    ).toEqual([
      {
        kind: 'sent',
        transactionId: '0xsource',
        networkId: 'evm--1',
        showExplorer: true,
      },
      {
        kind: 'received',
        transactionId: undefined,
        networkId: 'evm--1',
        showExplorer: false,
        showPendingNote: true,
      },
    ]);
  });

  it('reads structured hashes for a completed same-chain swap', () => {
    expect(
      getSwapHistoryTransactionIdRows(
        createHistory({
          provider: 'SwapHifiSwap',
          status: ESwapTxHistoryStatus.SUCCESS,
          swapOrderHash: {
            fromTxHash: '0xstructured-source',
            toTxHash: '0xtarget',
          },
        }),
      ),
    ).toEqual([
      {
        kind: 'sent',
        transactionId: '0xstructured-source',
        networkId: 'evm--1',
        showExplorer: true,
      },
      {
        kind: 'received',
        transactionId: '0xtarget',
        networkId: 'evm--1',
        showExplorer: true,
        showPendingNote: false,
      },
    ]);
  });

  it('uses source and target labels for cross-chain swaps', () => {
    expect(
      getSwapHistoryTransactionIdRows(
        createHistory({
          fromNetworkId: 'evm--56',
          toNetworkId: 'evm--1',
          receiverTransactionId: '0xtarget',
        }),
      ),
    ).toEqual([
      {
        kind: 'source',
        transactionId: '0xsource',
        networkId: 'evm--56',
        showExplorer: true,
      },
      {
        kind: 'target',
        transactionId: '0xtarget',
        networkId: 'evm--1',
        showExplorer: true,
        showPendingNote: false,
      },
    ]);
  });

  it('falls back to legacy transaction IDs when structured hashes are empty', () => {
    expect(
      getSwapHistoryTransactionIdRows(
        createHistory({
          fromNetworkId: 'evm--56',
          toNetworkId: 'evm--1',
          receiverTransactionId: '0xtarget',
          swapOrderHash: {
            fromTxHash: '',
            toTxHash: '',
          },
        }),
      ),
    ).toEqual([
      {
        kind: 'source',
        transactionId: '0xsource',
        networkId: 'evm--56',
        showExplorer: true,
      },
      {
        kind: 'target',
        transactionId: '0xtarget',
        networkId: 'evm--1',
        showExplorer: true,
        showPendingNote: false,
      },
    ]);
  });

  it('falls back to one transaction row when only the target hash exists', () => {
    expect(
      getSwapHistoryTransactionIdRows(
        createHistory({
          fromNetworkId: 'evm--56',
          toNetworkId: 'evm--1',
          txId: null,
          receiverTransactionId: '0xtarget',
        }),
      ),
    ).toEqual([
      {
        kind: 'transaction',
        transactionId: '0xtarget',
        networkId: 'evm--1',
        showExplorer: true,
      },
    ]);
  });

  it.each([
    ESwapTxHistoryStatus.FAILED,
    ESwapTxHistoryStatus.CANCELED,
    ESwapTxHistoryStatus.CANCELING,
  ])('hides the second row for %s orders', (status) => {
    expect(
      getSwapHistoryTransactionIdRows(
        createHistory({
          provider: 'SwapHifiSwap',
          status,
          receiverTransactionId: '0xtarget',
        }),
      ),
    ).toEqual([
      {
        kind: 'sent',
        transactionId: '0xsource',
        networkId: 'evm--1',
        showExplorer: true,
      },
    ]);
  });

  it('renders the refund hash as the second row', () => {
    expect(
      getSwapHistoryTransactionIdRows(
        createHistory({
          status: ESwapTxHistoryStatus.FAILED,
          fromNetworkId: 'evm--56',
          toNetworkId: 'evm--1',
          crossChainStatus: ESwapCrossChainStatus.REFUNDED,
          swapOrderHash: {
            fromTxHash: '0xsource',
            refundHash: '0xrefund',
          },
        }),
      ),
    ).toEqual([
      {
        kind: 'source',
        transactionId: '0xsource',
        networkId: 'evm--56',
        showExplorer: true,
      },
      {
        kind: 'refund',
        transactionId: '0xrefund',
        networkId: 'evm--56',
        showExplorer: true,
      },
    ]);
  });

  it('renders the refund hash when state-tx only returns the refunded state', () => {
    expect(
      getSwapHistoryTransactionIdRows(
        createHistory({
          status: ESwapTxHistoryStatus.REFUNDED,
          fromNetworkId: 'evm--1',
          toNetworkId: 'btc--0',
          swapOrderHash: {
            fromTxHash: '0xsource',
            refundHash: '0xrefund',
          },
        }),
      ),
    ).toEqual([
      {
        kind: 'source',
        transactionId: '0xsource',
        networkId: 'evm--1',
        showExplorer: true,
      },
      {
        kind: 'refund',
        transactionId: '0xrefund',
        networkId: 'evm--1',
        showExplorer: true,
      },
    ]);
  });

  it('does not render a pending target row for an expired order', () => {
    expect(
      getSwapHistoryTransactionIdRows(
        createHistory({
          provider: 'Swap1inchFusion',
          status: ESwapTxHistoryStatus.EXPIRED,
          fromNetworkId: 'evm--1',
          toNetworkId: 'evm--1',
        }),
      ),
    ).toEqual([
      {
        kind: 'transaction',
        transactionId: '0xsource',
        networkId: 'evm--1',
        showExplorer: true,
      },
    ]);
  });

  it('ignores a stale refund hash after the target chain succeeds', () => {
    expect(
      getSwapHistoryTransactionIdRows(
        createHistory({
          status: ESwapTxHistoryStatus.SUCCESS,
          fromNetworkId: 'evm--56',
          toNetworkId: 'evm--1',
          crossChainStatus: ESwapCrossChainStatus.TO_SUCCESS,
          receiverTransactionId: '0xtarget',
          swapOrderHash: {
            fromTxHash: '0xsource',
            toTxHash: '0xtarget',
            refundHash: '0xstale-refund',
          },
        }),
      ),
    ).toEqual([
      {
        kind: 'source',
        transactionId: '0xsource',
        networkId: 'evm--56',
        showExplorer: true,
      },
      {
        kind: 'target',
        transactionId: '0xtarget',
        networkId: 'evm--1',
        showExplorer: true,
        showPendingNote: false,
      },
    ]);
  });

  it('shows the tracked Private Send payment instead of a stale provider hash', () => {
    expect(
      getSwapHistoryTransactionIdRows(
        createHistory({
          provider: 'SwapRocketXPrivateSend',
          protocol: EProtocolOfExchange.PRIVATE_SEND,
          fromNetworkId: 'evm--56',
          toNetworkId: 'evm--1',
          receiverTransactionId: '0xtarget',
          swapOrderHash: { fromTxHash: '0xreplaced' },
        }),
      ),
    ).toEqual([
      {
        kind: 'transaction',
        transactionId: '0xsource',
        networkId: 'evm--56',
        showExplorer: false,
      },
    ]);
  });
});
