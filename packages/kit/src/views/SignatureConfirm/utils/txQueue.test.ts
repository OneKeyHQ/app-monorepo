import type { IUnsignedTxPro } from '@onekeyhq/core/src/types';
import type { ITransferPayload } from '@onekeyhq/kit-bg/src/vaults/types';

import { LinkedDeck } from '../../../hooks/useLinkedList';

import {
  getQueuedTxTransferPayload,
  refreshExpiringTx,
  showAdjacentQueuedTx,
  showNextQueuedTx,
} from './txQueue';

import type { IHasId } from '../../../hooks/useLinkedList';

type IRefreshParams = {
  accountId: string;
  networkId: string;
  unsignedTx: IUnsignedTxPro;
};
const mockRefreshExpiringUnsignedTx = jest.fn<
  Promise<IUnsignedTxPro>,
  [IRefreshParams]
>();

const mockStepFailed = jest.fn<void, [unknown]>();
jest.mock('@onekeyhq/shared/src/logger/logger', () => ({
  defaultLogger: {
    approval: {
      revoke: { stepFailed: (params: unknown) => mockStepFailed(params) },
    },
  },
}));
jest.mock('../../../background/instance/backgroundApiProxy', () => ({
  __esModule: true,
  default: {
    serviceSend: {
      refreshExpiringUnsignedTx: (params: IRefreshParams) =>
        mockRefreshExpiringUnsignedTx(params),
    },
  },
}));

const TRON = 'tron--0x2b6653dc';
const ETH = 'evm--1';
const TRON_ACCOUNT = "hd-1--m/44'/195'/0'/0/0";
const EVM_ACCOUNT = "hd-1--m/44'/60'/0'/0/0";

function tx(uuid: string, accountId = TRON_ACCOUNT, networkId = TRON) {
  return {
    uuid,
    accountId,
    networkId,
    encodedTx: { txID: `stale-${uuid}` },
    approveInfo: { spender: 'TSpender' },
  } as unknown as IUnsignedTxPro & IHasId;
}

// The same request as the vault builds it again: a new tx under the same uuid.
function rebuiltFrom(queuedTx: IUnsignedTxPro) {
  return {
    ...queuedTx,
    encodedTx: { txID: `fresh-${queuedTx.uuid ?? ''}` },
  } as unknown as IUnsignedTxPro;
}

function setup(txs: (IUnsignedTxPro & IHasId)[]) {
  const unsignedTxQueue = new LinkedDeck<IUnsignedTxPro & IHasId>(txs);
  // What the page does, in the order it does it.
  const page: (string | IUnsignedTxPro[])[] = [];
  const updateDecodedTxsInit = jest.fn((init: boolean) => {
    page.push(`decodedTxsInit:${String(init)}`);
  });
  const updateUnsignedTxs = jest.fn((unsignedTxs: IUnsignedTxPro[]) => {
    page.push(unsignedTxs);
  });
  return {
    unsignedTxQueue,
    page,
    updateUnsignedTxs,
    params: { unsignedTxQueue, updateDecodedTxsInit, updateUnsignedTxs },
  };
}

beforeEach(() => {
  mockStepFailed.mockReset();
  mockRefreshExpiringUnsignedTx.mockReset();
  mockRefreshExpiringUnsignedTx.mockImplementation(
    async ({ unsignedTx }) => unsignedTx,
  );
});

describe('showNextQueuedTx', () => {
  it('shows the next TRON revoke as it was built again, under the same uuid', async () => {
    const second = tx('tx-2');
    const rebuilt = rebuiltFrom(second);
    mockRefreshExpiringUnsignedTx.mockResolvedValue(rebuilt);
    const { params, page, unsignedTxQueue } = setup([tx('tx-1'), second]);

    await showNextQueuedTx(params);

    expect(mockRefreshExpiringUnsignedTx).toHaveBeenCalledWith({
      accountId: TRON_ACCOUNT,
      networkId: TRON,
      unsignedTx: second,
    });
    // The button is held back before the request changes.
    expect(page).toEqual(['decodedTxsInit:false', [rebuilt]]);
    expect((page[1] as IUnsignedTxPro[])[0].uuid).toBe('tx-2');
    expect(unsignedTxQueue.size).toBe(1);
    expect(unsignedTxQueue.current?.uuid).toBe('tx-2');
  });

  it('holds the button back while the next request is refreshed', async () => {
    const pending: ((value: IUnsignedTxPro) => void)[] = [];
    mockRefreshExpiringUnsignedTx.mockImplementation(
      () =>
        new Promise((resolve) => {
          pending.push(resolve);
        }),
    );
    const second = tx('tx-2');
    const { params, page } = setup([tx('tx-1'), second]);

    const showing = showNextQueuedTx(params);

    expect(page).toEqual(['decodedTxsInit:false']);
    pending[0](second);
    await showing;
    expect(page).toEqual(['decodedTxsInit:false', [second]]);
  });

  it('shows an EVM request exactly as it was queued', async () => {
    const second = tx('tx-2', EVM_ACCOUNT, ETH);
    const { params, page } = setup([tx('tx-1', EVM_ACCOUNT, ETH), second]);

    await showNextQueuedTx(params);

    expect(page).toEqual(['decodedTxsInit:false', [second]]);
    expect((page[1] as IUnsignedTxPro[])[0]).toBe(second);
  });

  it('asks with the account and network of the next request, not of the first', async () => {
    const second = tx('tx-2', TRON_ACCOUNT, TRON);
    const { params } = setup([tx('tx-1', EVM_ACCOUNT, ETH), second]);

    await showNextQueuedTx(params);

    expect(mockRefreshExpiringUnsignedTx).toHaveBeenCalledWith({
      accountId: TRON_ACCOUNT,
      networkId: TRON,
      unsignedTx: second,
    });
  });

  it('shows the request as it was built when it cannot be refreshed', async () => {
    mockRefreshExpiringUnsignedTx.mockRejectedValue(new Error('network'));
    const second = tx('tx-2');
    const { params, page } = setup([tx('tx-1'), second]);

    await showNextQueuedTx(params);

    expect(page).toEqual(['decodedTxsInit:false', [second]]);
  });

  it('removes nothing more when it is asked for again while the next request is built', async () => {
    const pending = new Map<string, (value: IUnsignedTxPro) => void>();
    mockRefreshExpiringUnsignedTx.mockImplementation(
      ({ unsignedTx }) =>
        new Promise((resolve) => {
          pending.set(unsignedTx.uuid ?? '', resolve);
        }),
    );
    const second = tx('tx-2');
    const third = tx('tx-3');
    const { params, updateUnsignedTxs, unsignedTxQueue } = setup([
      tx('tx-1'),
      second,
      third,
    ]);

    // Skip, and Skip again before the second request is on the page: it was
    // never shown, so it is not the one to leave.
    const showingSecond = showNextQueuedTx(params);
    const pressedAgain = showNextQueuedTx(params);
    expect(unsignedTxQueue.size).toBe(2);
    expect(unsignedTxQueue.current?.uuid).toBe('tx-2');
    pending.get('tx-2')?.(rebuiltFrom(second));
    await Promise.all([showingSecond, pressedAgain]);

    expect(updateUnsignedTxs.mock.calls).toEqual([[[rebuiltFrom(second)]]]);
    expect(mockRefreshExpiringUnsignedTx).toHaveBeenCalledTimes(1);

    // Shown, the second request can be left like any other.
    const showingThird = showNextQueuedTx(params);
    pending.get('tx-3')?.(rebuiltFrom(third));
    await showingThird;

    expect(unsignedTxQueue.size).toBe(1);
    expect(updateUnsignedTxs).toHaveBeenLastCalledWith([rebuiltFrom(third)]);
  });

  it('moves on again after a request that could not be refreshed', async () => {
    mockRefreshExpiringUnsignedTx.mockRejectedValue(new Error('network'));
    const third = tx('tx-3');
    const { params, updateUnsignedTxs } = setup([
      tx('tx-1'),
      tx('tx-2'),
      third,
    ]);

    await showNextQueuedTx(params);
    await showNextQueuedTx(params);

    expect(updateUnsignedTxs).toHaveBeenLastCalledWith([third]);
  });

  it('does nothing more when the queue has no next request', async () => {
    const { params, page, unsignedTxQueue } = setup([tx('tx-1')]);

    await showNextQueuedTx(params);

    expect(unsignedTxQueue.size).toBe(0);
    expect(page).toEqual([]);
    expect(mockRefreshExpiringUnsignedTx).not.toHaveBeenCalled();
  });
});

describe('refreshExpiringTx', () => {
  it('is the tx as the network built it again', async () => {
    const queued = tx('tx-1');
    const rebuilt = rebuiltFrom(queued);
    mockRefreshExpiringUnsignedTx.mockResolvedValue(rebuilt);

    await expect(refreshExpiringTx(queued)).resolves.toBe(rebuilt);
    expect(mockStepFailed).not.toHaveBeenCalled();
  });

  it('is the tx as it was built when it cannot be refreshed, and keeps what failed', async () => {
    const error = new Error('network');
    mockRefreshExpiringUnsignedTx.mockRejectedValue(error);
    const queued = tx('tx-1');

    await expect(refreshExpiringTx(queued)).resolves.toBe(queued);
    expect(mockStepFailed).toHaveBeenCalledWith({
      step: 'refreshTx',
      networkId: TRON,
      error,
    });
  });

  it('asks nothing for a tx without an account or a network', async () => {
    const queued = { uuid: 'tx-1' } as unknown as IUnsignedTxPro;

    await expect(refreshExpiringTx(queued)).resolves.toBe(queued);
    expect(mockRefreshExpiringUnsignedTx).not.toHaveBeenCalled();
  });
});

// The arrows of the queue move to a request without leaving one.
describe('showAdjacentQueuedTx', () => {
  it('shows the request the arrows move to as it was built again, and keeps the whole queue', async () => {
    const first = tx('tx-1');
    const second = tx('tx-2');
    const { params, page, unsignedTxQueue } = setup([first, second]);
    mockRefreshExpiringUnsignedTx.mockImplementation(async ({ unsignedTx }) =>
      rebuiltFrom(unsignedTx),
    );

    await showAdjacentQueuedTx(params, 'next');
    await showAdjacentQueuedTx(params, 'prev');

    // The button is held back each time before the request changes, and a
    // request that is come back to is refreshed again.
    expect(page).toEqual([
      'decodedTxsInit:false',
      [rebuiltFrom(second)],
      'decodedTxsInit:false',
      [rebuiltFrom(first)],
    ]);
    expect(unsignedTxQueue.size).toBe(2);
  });

  it('keeps the queue where the arrows moved it until that request is shown', async () => {
    const pending = new Map<string, (value: IUnsignedTxPro) => void>();
    mockRefreshExpiringUnsignedTx.mockImplementation(
      ({ unsignedTx }) =>
        new Promise((resolve) => {
          pending.set(unsignedTx.uuid ?? '', resolve);
        }),
    );
    const second = tx('tx-2');
    const { params, updateUnsignedTxs, unsignedTxQueue } = setup([
      tx('tx-1'),
      second,
      tx('tx-3'),
    ]);

    const showingSecond = showAdjacentQueuedTx(params, 'next');
    // The arrow again, and Cancel: neither acts on a request that is not on
    // the page yet.
    const pressedAgain = showAdjacentQueuedTx(params, 'next');
    const cancelled = showNextQueuedTx(params);
    pending.get('tx-2')?.(rebuiltFrom(second));
    await Promise.all([showingSecond, pressedAgain, cancelled]);

    expect(unsignedTxQueue.size).toBe(3);
    expect(unsignedTxQueue.current?.uuid).toBe('tx-2');
    expect(updateUnsignedTxs.mock.calls).toEqual([[[rebuiltFrom(second)]]]);
  });
});

describe('getQueuedTxTransferPayload', () => {
  // What a revoke is opened with: the answer of the claim, and whatever
  // else the page was handed.
  const claimed = {
    isTronResourceAutoClaimed: true,
    txOriginalFee: { totalNative: '13.5', totalFiat: '4.2' },
    memo: 'kept',
  } as unknown as ITransferPayload;
  const payloadFor = (
    currentTxUuid: string | undefined,
    transferPayload: ITransferPayload = claimed,
    isQueueMode = true,
  ) =>
    getQueuedTxTransferPayload({
      transferPayload,
      isQueueMode,
      firstTxUuid: 'tx-1',
      currentTxUuid,
    });

  it('keeps what the claim saved for the request it was made for', () => {
    expect(payloadFor('tx-1')).toBe(claimed);
  });

  it('shows a later request of the queue without it, and with the rest', () => {
    expect(payloadFor('tx-2')).toEqual({
      isTronResourceAutoClaimed: undefined,
      txOriginalFee: undefined,
      memo: 'kept',
    });
    // Back at the first request it is shown again.
    expect(payloadFor('tx-1')).toBe(claimed);
  });

  it('leaves a payload without a claim, and a page without a queue, as they are', () => {
    const offered = {
      tronResourceLoginTxUuid: 'tx-1',
    } as unknown as ITransferPayload;
    expect(payloadFor('tx-2', offered)).toBe(offered);
    expect(
      getQueuedTxTransferPayload({
        transferPayload: undefined,
        isQueueMode: true,
        firstTxUuid: 'tx-1',
        currentTxUuid: 'tx-2',
      }),
    ).toBeUndefined();
    // A single request may be built again under another uuid.
    expect(payloadFor('tx-1-rebuilt', claimed, false)).toBe(claimed);
    expect(
      getQueuedTxTransferPayload({
        transferPayload: claimed,
        isQueueMode: undefined,
        firstTxUuid: 'tx-1',
        currentTxUuid: 'tx-1-rebuilt',
      }),
    ).toBe(claimed);
  });
});
