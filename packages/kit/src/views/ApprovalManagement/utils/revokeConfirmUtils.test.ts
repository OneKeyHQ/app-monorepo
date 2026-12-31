import type { IUnsignedTxPro } from '@onekeyhq/core/src/types';

import { getRevokeConfirmTransferPayload } from './revokeConfirmUtils';

const mockPreActionsBeforeConfirm = jest.fn<Promise<unknown>, unknown[]>();

jest.mock('../../../background/instance/backgroundApiProxy', () => ({
  __esModule: true,
  default: {
    serviceSignatureConfirm: {
      preActionsBeforeConfirm: (...args: unknown[]) =>
        mockPreActionsBeforeConfirm(...args),
    },
  },
}));

const TRON = 'tron--0x2b6653dc';
const ETH = 'evm--1';
const TRON_ACCOUNT = "hd-1--m/44'/195'/0'/0/0";
const EVM_ACCOUNT = "hd-1--m/44'/60'/0'/0/0";

function tx(uuid: string, accountId: string, networkId: string) {
  return { uuid, accountId, networkId, encodedTx: {} } as IUnsignedTxPro;
}

beforeEach(() => {
  mockPreActionsBeforeConfirm.mockReset();
});

describe('getRevokeConfirmTransferPayload', () => {
  it('passes on the free energy claim of a TRON revoke', async () => {
    const claimed = {
      isTronResourceAutoClaimed: true,
      txOriginalFee: { totalNative: '13.5', totalFiat: '4.2' },
    };
    mockPreActionsBeforeConfirm.mockResolvedValue(claimed);
    const revoke = tx('tx-1', TRON_ACCOUNT, TRON);

    await expect(
      getRevokeConfirmTransferPayload({ unsignedTxs: [revoke] }),
    ).resolves.toEqual(claimed);
    expect(mockPreActionsBeforeConfirm).toHaveBeenCalledWith({
      accountId: TRON_ACCOUNT,
      networkId: TRON,
      unsignedTxs: [revoke],
    });
  });

  it('passes on the sign-in offer for the tx it was made for', async () => {
    mockPreActionsBeforeConfirm.mockResolvedValue({
      tronResourceLoginTxUuid: 'tx-1',
    });

    await expect(
      getRevokeConfirmTransferPayload({
        unsignedTxs: [tx('tx-1', TRON_ACCOUNT, TRON)],
      }),
    ).resolves.toEqual({ tronResourceLoginTxUuid: 'tx-1' });
  });

  // An EVM revoke opened its confirm page without a transfer payload. An empty
  // one would be a change the page can see.
  it.each([
    ['nothing', undefined],
    ['null', null],
    ['an empty answer', {}],
  ])(
    'returns no payload when the network answers %s',
    async (_label, answer) => {
      mockPreActionsBeforeConfirm.mockResolvedValue(answer);

      await expect(
        getRevokeConfirmTransferPayload({
          unsignedTxs: [tx('tx-1', EVM_ACCOUNT, ETH)],
        }),
      ).resolves.toBeUndefined();
    },
  );

  it('asks for the first tx only when a queue is of one account and network', async () => {
    mockPreActionsBeforeConfirm.mockResolvedValue({
      isTronResourceAutoClaimed: true,
    });
    const first = tx('tx-1', TRON_ACCOUNT, TRON);

    await expect(
      getRevokeConfirmTransferPayload({
        unsignedTxs: [first, tx('tx-2', TRON_ACCOUNT, TRON)],
      }),
    ).resolves.toEqual({ isTronResourceAutoClaimed: true });
    expect(mockPreActionsBeforeConfirm).toHaveBeenCalledTimes(1);
    expect(mockPreActionsBeforeConfirm).toHaveBeenCalledWith(
      expect.objectContaining({ unsignedTxs: [first] }),
    );
  });

  // The answer would stay on the page for the txs of the other network.
  it.each([
    [
      'another network',
      [tx('tx-1', TRON_ACCOUNT, TRON), tx('tx-2', EVM_ACCOUNT, ETH)],
    ],
    [
      'another account',
      [tx('tx-1', TRON_ACCOUNT, TRON), tx('tx-2', 'imported--195--x', TRON)],
    ],
  ])('does not ask when the queue also holds a tx of %s', async (_l, txs) => {
    await expect(
      getRevokeConfirmTransferPayload({ unsignedTxs: txs }),
    ).resolves.toBeUndefined();
    expect(mockPreActionsBeforeConfirm).not.toHaveBeenCalled();
  });

  it('lets the revoke go on when the step fails', async () => {
    mockPreActionsBeforeConfirm.mockRejectedValue(new Error('network'));

    await expect(
      getRevokeConfirmTransferPayload({
        unsignedTxs: [tx('tx-1', TRON_ACCOUNT, TRON)],
      }),
    ).resolves.toBeUndefined();
  });

  it('does not ask without a tx, an account or a network', async () => {
    await expect(
      getRevokeConfirmTransferPayload({ unsignedTxs: [] }),
    ).resolves.toBeUndefined();
    await expect(
      getRevokeConfirmTransferPayload({
        unsignedTxs: [{ uuid: 'tx-1', encodedTx: {} } as IUnsignedTxPro],
      }),
    ).resolves.toBeUndefined();
    expect(mockPreActionsBeforeConfirm).not.toHaveBeenCalled();
  });
});
