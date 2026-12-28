import type { IUnsignedTxPro } from '@onekeyhq/core/src/types';

import { LinkedDeck } from '../../../hooks/useLinkedList';

import { showNextQueuedTx } from './txQueue';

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

  it('shows only the latest request when one is skipped while it is refreshed', async () => {
    const pending = new Map<string, (value: IUnsignedTxPro) => void>();
    mockRefreshExpiringUnsignedTx.mockImplementation(
      ({ unsignedTx }) =>
        new Promise((resolve) => {
          pending.set(unsignedTx.uuid ?? '', resolve);
        }),
    );
    const second = tx('tx-2');
    const third = tx('tx-3');
    const { params, updateUnsignedTxs } = setup([tx('tx-1'), second, third]);

    const showingSecond = showNextQueuedTx(params);
    const showingThird = showNextQueuedTx(params);
    const rebuiltThird = rebuiltFrom(third);
    pending.get('tx-3')?.(rebuiltThird);
    pending.get('tx-2')?.(rebuiltFrom(second));
    await Promise.all([showingSecond, showingThird]);

    expect(updateUnsignedTxs).toHaveBeenCalledTimes(1);
    expect(updateUnsignedTxs).toHaveBeenCalledWith([rebuiltThird]);
  });

  it('does nothing more when the queue has no next request', async () => {
    const { params, page, unsignedTxQueue } = setup([tx('tx-1')]);

    await showNextQueuedTx(params);

    expect(unsignedTxQueue.size).toBe(0);
    expect(page).toEqual([]);
    expect(mockRefreshExpiringUnsignedTx).not.toHaveBeenCalled();
  });
});
