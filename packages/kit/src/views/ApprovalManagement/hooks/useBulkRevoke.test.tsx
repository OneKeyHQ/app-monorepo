/** @jest-environment jsdom */

import { act, renderHook, waitFor } from '@testing-library/react';

import type { IUnsignedTxPro } from '@onekeyhq/core/src/types';
import { OneKeyLocalError } from '@onekeyhq/shared/src/errors';
import approvalUtils from '@onekeyhq/shared/src/utils/approvalUtils';
import type { IContractApproval } from '@onekeyhq/shared/types/approval';
import type { IToken } from '@onekeyhq/shared/types/token';

import { useBulkRevoke } from './useBulkRevoke';

import type { IHasId, LinkedDeck } from '../../../hooks/useLinkedList';

const mockPush = jest.fn<void, unknown[]>();
const mockPushOwnConfirmSheet = jest.fn<void, unknown[]>();
const mockPreActionsBeforeConfirm = jest.fn<Promise<unknown>, unknown[]>();
type IRefreshTxParams = {
  accountId: string;
  networkId: string;
  unsignedTx: IUnsignedTxPro;
};
const mockRefreshExpiringUnsignedTx = jest.fn<
  Promise<IUnsignedTxPro>,
  [IRefreshTxParams]
>();
const mockStepFailed = jest.fn<void, [unknown]>();
type IPrepareTxParams = {
  accountId: string;
  networkId: string;
  approveInfo: { tokenInfo: { address: string } };
  withoutNonce?: boolean;
  withUuid?: boolean;
};
const mockPrepareSendConfirmUnsignedTx = jest.fn<
  Promise<unknown>,
  [IPrepareTxParams]
>();
let mockIsConfirmSheetEnabled = false;

jest.mock('react-intl', () => {
  const intl = { formatMessage: ({ id }: { id: string }) => id };
  return { useIntl: () => intl };
});
jest.mock('@onekeyhq/components', () => ({
  Badge: () => null,
  Dialog: { show: jest.fn() },
  SizableText: () => null,
  Toast: { error: jest.fn() },
  XStack: () => null,
  YStack: () => null,
}));
jest.mock('@onekeyhq/kit/src/components/ListItem', () => ({
  ListItem: () => null,
}));
jest.mock('@onekeyhq/kit/src/components/OneKeyAuth/useOneKeyAuth', () => ({
  useOneKeyAuth: () => ({
    isPrimeActive: false,
    isPrimeSubscriptionActive: false,
  }),
}));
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
    serviceSignatureConfirm: {
      preActionsBeforeConfirm: (...args: unknown[]) =>
        mockPreActionsBeforeConfirm(...args),
    },
    serviceAccount: {
      getAccountAddressForApi: async () =>
        'TOwnerAddressMixedCase1111111111111',
    },
    serviceSend: {
      prepareSendConfirmUnsignedTx: (params: IPrepareTxParams) =>
        mockPrepareSendConfirmUnsignedTx(params),
      refreshExpiringUnsignedTx: (params: IRefreshTxParams) =>
        mockRefreshExpiringUnsignedTx(params),
    },
  },
}));
jest.mock('../../../hooks/useAppNavigation', () => {
  // Stable, as the real hook's navigation is.
  const navigation = { push: (...args: unknown[]) => mockPush(...args) };
  return { __esModule: true, default: () => navigation };
});
jest.mock('../../../hooks/useSignatureConfirm', () => ({
  pushOwnConfirmSheet: (...args: unknown[]) => mockPushOwnConfirmSheet(...args),
  useIsConfirmSheetEnabled: () => mockIsConfirmSheetEnabled,
}));
jest.mock('../../Prime/hooks/usePrimeAvailable', () => ({
  usePrimeAvailable: () => ({ isPrimeAvailable: false }),
}));
jest.mock('../../Prime/hooks/usePrimeFeatureAccess', () => ({
  usePrimeFeatureAccess: () => ({ ensureFeatureAccess: jest.fn() }),
}));

const TRON = 'tron--0x2b6653dc';
const ETH = 'evm--1';
const TRON_ACCOUNT = "hd-1--m/44'/195'/0'/0/0";
const EVM_ACCOUNT = "hd-1--m/44'/60'/0'/0/0";

function tx(uuid: string, accountId: string, networkId: string) {
  return {
    id: uuid,
    uuid,
    accountId,
    networkId,
    encodedTx: {},
  } as unknown as IUnsignedTxPro & IHasId;
}

// The params the confirm page was opened with, whichever way it was opened.
function confirmParams() {
  if (mockPush.mock.calls.length) {
    return mockPush.mock.calls[0][1] as Record<string, unknown>;
  }
  const [, sheet] = mockPushOwnConfirmSheet.mock.calls[0] as [
    unknown,
    { params: { params: Record<string, unknown> } },
  ];
  return sheet.params.params;
}

// The first tx is refreshed before the claim is asked for.
const claimAskedFor = () =>
  waitFor(() => expect(mockPreActionsBeforeConfirm).toHaveBeenCalled());

beforeEach(() => {
  mockPush.mockReset();
  mockPushOwnConfirmSheet.mockReset();
  mockPreActionsBeforeConfirm.mockReset();
  mockPreActionsBeforeConfirm.mockResolvedValue(undefined);
  mockPrepareSendConfirmUnsignedTx.mockReset();
  // As most networks answer: the tx as it is.
  mockRefreshExpiringUnsignedTx
    .mockReset()
    .mockImplementation(async ({ unsignedTx }) => unsignedTx);
  mockStepFailed.mockReset();
  mockIsConfirmSheetEnabled = false;
});

describe('useBulkRevoke: revoking one by one', () => {
  it('opens an EVM revoke with the params it always had', async () => {
    const { result } = renderHook(() => useBulkRevoke());
    const revoke = tx('tx-1', EVM_ACCOUNT, ETH);

    await act(async () => {
      await result.current.navigationToOneByOneRevoke({
        unsignedTxs: [revoke],
      });
    });

    expect(mockPush).toHaveBeenCalledTimes(1);
    expect(confirmParams()).toEqual({
      accountId: EVM_ACCOUNT,
      networkId: ETH,
      unsignedTxs: [revoke],
      isQueueMode: false,
      unsignedTxQueue: undefined,
    });
    expect('transferPayload' in confirmParams()).toBe(false);
  });

  it('opens a TRON revoke with its free energy claim', async () => {
    const claimed = {
      isTronResourceAutoClaimed: true,
      txOriginalFee: { totalNative: '13.5', totalFiat: '4.2' },
    };
    mockPreActionsBeforeConfirm.mockResolvedValue(claimed);
    const { result } = renderHook(() => useBulkRevoke());
    const revoke = tx('tx-1', TRON_ACCOUNT, TRON);

    await act(async () => {
      await result.current.navigationToOneByOneRevoke({
        unsignedTxs: [revoke],
      });
    });

    expect(mockPreActionsBeforeConfirm).toHaveBeenCalledWith({
      accountId: TRON_ACCOUNT,
      networkId: TRON,
      unsignedTxs: [revoke],
    });
    expect(confirmParams()).toMatchObject({
      accountId: TRON_ACCOUNT,
      networkId: TRON,
      unsignedTxs: [revoke],
      transferPayload: claimed,
    });
  });

  it('passes the claim to the confirm sheet as well', async () => {
    mockIsConfirmSheetEnabled = true;
    mockPreActionsBeforeConfirm.mockResolvedValue({
      tronResourceLoginTxUuid: 'tx-1',
    });
    const { result } = renderHook(() => useBulkRevoke());

    await act(async () => {
      await result.current.navigationToOneByOneRevoke({
        unsignedTxs: [tx('tx-1', TRON_ACCOUNT, TRON)],
      });
    });

    expect(mockPush).not.toHaveBeenCalled();
    expect(confirmParams()).toMatchObject({
      isOverSendForm: true,
      transferPayload: { tronResourceLoginTxUuid: 'tx-1' },
    });
  });

  it('queues the txs of one TRON account behind the claimed first one', async () => {
    mockPreActionsBeforeConfirm.mockResolvedValue({
      isTronResourceAutoClaimed: true,
    });
    const { result } = renderHook(() => useBulkRevoke());
    const first = tx('tx-1', TRON_ACCOUNT, TRON);
    const second = tx('tx-2', TRON_ACCOUNT, TRON);

    await act(async () => {
      await result.current.navigationToOneByOneRevoke({
        unsignedTxs: [first, second],
      });
    });

    const params = confirmParams();
    expect(params).toMatchObject({
      unsignedTxs: [first],
      isQueueMode: true,
      transferPayload: { isTronResourceAutoClaimed: true },
    });
    expect(params.unsignedTxQueue).toBeDefined();
  });

  // A guest gets no claim: the vault answers with the tx its sign-in offer is
  // for, and the confirm page shows the offer for the tx with that uuid.
  it('hands the sign-in offer of a guest to the first tx of a TRON queue', async () => {
    mockPreActionsBeforeConfirm.mockResolvedValue({
      tronResourceLoginTxUuid: 'tx-1',
    });
    const { result } = renderHook(() => useBulkRevoke());
    const first = tx('tx-1', TRON_ACCOUNT, TRON);

    await act(async () => {
      await result.current.navigationToOneByOneRevoke({
        unsignedTxs: [first, tx('tx-2', TRON_ACCOUNT, TRON)],
      });
    });

    const params = confirmParams() as {
      unsignedTxs: { uuid: string }[];
      transferPayload: { tronResourceLoginTxUuid: string };
    };
    expect(params.transferPayload).toEqual({ tronResourceLoginTxUuid: 'tx-1' });
    expect(params.unsignedTxs).toEqual([first]);
    expect(params.unsignedTxs[0].uuid).toBe(
      params.transferPayload.tronResourceLoginTxUuid,
    );
  });

  // The txs were built when the choice of how to revoke was offered, and that
  // dialog can stay open past what a TRON tx lives.
  it('opens with the first tx built again, claims for that one, and queues it', async () => {
    const first = tx('tx-1', TRON_ACCOUNT, TRON);
    const second = tx('tx-2', TRON_ACCOUNT, TRON);
    const rebuilt = {
      ...first,
      encodedTx: { txID: 'fresh' },
    } as unknown as IUnsignedTxPro & IHasId;
    mockRefreshExpiringUnsignedTx.mockResolvedValue(rebuilt);
    mockPreActionsBeforeConfirm.mockResolvedValue({
      isTronResourceAutoClaimed: true,
    });
    const { result } = renderHook(() => useBulkRevoke());

    await act(async () => {
      await result.current.navigationToOneByOneRevoke({
        unsignedTxs: [first, second],
      });
    });

    // Only the tx the page opens with: the next ones are refreshed at their
    // turn.
    expect(mockRefreshExpiringUnsignedTx.mock.calls).toEqual([
      [{ accountId: TRON_ACCOUNT, networkId: TRON, unsignedTx: first }],
    ]);
    expect(mockPreActionsBeforeConfirm).toHaveBeenCalledWith(
      expect.objectContaining({ unsignedTxs: [rebuilt] }),
    );
    const params = confirmParams() as {
      unsignedTxs: IUnsignedTxPro[];
      unsignedTxQueue: LinkedDeck<IUnsignedTxPro & IHasId>;
    };
    expect(params.unsignedTxs).toEqual([rebuilt]);
    expect(params.unsignedTxQueue.toArray()).toEqual([rebuilt, second]);
  });

  it('opens with the first tx as it was built when it cannot be refreshed', async () => {
    const error = new OneKeyLocalError('network');
    mockRefreshExpiringUnsignedTx.mockRejectedValue(error);
    const first = tx('tx-1', TRON_ACCOUNT, TRON);
    const { result } = renderHook(() => useBulkRevoke());

    await act(async () => {
      await result.current.navigationToOneByOneRevoke({ unsignedTxs: [first] });
    });

    expect(confirmParams()).toMatchObject({ unsignedTxs: [first] });
    expect(mockStepFailed).toHaveBeenCalledWith({
      step: 'refreshTx',
      networkId: TRON,
      error,
    });
  });

  it('opens a queue across networks without the step of the first network', async () => {
    const { result } = renderHook(() => useBulkRevoke());

    await act(async () => {
      await result.current.navigationToOneByOneRevoke({
        unsignedTxs: [
          tx('tx-1', TRON_ACCOUNT, TRON),
          tx('tx-2', EVM_ACCOUNT, ETH),
        ],
      });
    });

    expect(mockPreActionsBeforeConfirm).not.toHaveBeenCalled();
    expect(confirmParams()).toMatchObject({ isQueueMode: true });
    expect('transferPayload' in confirmParams()).toBe(false);
  });

  it('shows the revoke button loading while the claim is asked for', async () => {
    let finishClaim: (value: unknown) => void = () => {};
    mockPreActionsBeforeConfirm.mockImplementation(
      () =>
        new Promise((resolve) => {
          finishClaim = resolve;
        }),
    );
    const { result } = renderHook(() => useBulkRevoke());
    const unsignedTxs = [tx('tx-1', TRON_ACCOUNT, TRON)];

    let opening: Promise<void> = Promise.resolve();
    act(() => {
      opening = result.current.navigationToOneByOneRevoke({ unsignedTxs });
    });
    expect(result.current.isBuildingRevokeTxs).toBe(true);
    expect(mockPush).not.toHaveBeenCalled();

    await claimAskedFor();
    await act(async () => {
      finishClaim(undefined);
      await opening;
    });
    expect(result.current.isBuildingRevokeTxs).toBe(false);
    expect(mockPush).toHaveBeenCalledTimes(1);
  });

  it('opens the confirm page once when tapped twice', async () => {
    let finishClaim: (value: unknown) => void = () => {};
    mockPreActionsBeforeConfirm.mockImplementation(
      () =>
        new Promise((resolve) => {
          finishClaim = resolve;
        }),
    );
    const { result } = renderHook(() => useBulkRevoke());
    const unsignedTxs = [tx('tx-1', TRON_ACCOUNT, TRON)];

    let taps: Promise<void>[] = [];
    act(() => {
      taps = [
        result.current.navigationToOneByOneRevoke({ unsignedTxs }),
        result.current.navigationToOneByOneRevoke({ unsignedTxs }),
      ];
    });
    await claimAskedFor();
    await act(async () => {
      finishClaim(undefined);
      await Promise.all(taps);
    });

    expect(mockPreActionsBeforeConfirm).toHaveBeenCalledTimes(1);
    expect(mockPush).toHaveBeenCalledTimes(1);
  });

  it('opens nothing when the page was left while the claim was asked for', async () => {
    let finishClaim: (value: unknown) => void = () => {};
    mockPreActionsBeforeConfirm.mockImplementation(
      () =>
        new Promise((resolve) => {
          finishClaim = resolve;
        }),
    );
    const { result, unmount } = renderHook(() => useBulkRevoke());

    let opening: Promise<void> = Promise.resolve();
    act(() => {
      opening = result.current.navigationToOneByOneRevoke({
        unsignedTxs: [tx('tx-1', TRON_ACCOUNT, TRON)],
      });
    });
    await claimAskedFor();
    unmount();
    await act(async () => {
      finishClaim({ isTronResourceAutoClaimed: true });
      await opening;
    });

    expect(mockPush).not.toHaveBeenCalled();
    expect(mockPushOwnConfirmSheet).not.toHaveBeenCalled();
  });
});

// The selected approvals are built into txs before the list or the confirm
// page opens. On TRON each build asks the node, and the tx starts to expire
// from then on.
describe('useBulkRevoke: building the revoke txs', () => {
  const SPENDER = 'TSpenderAddressMixedCase1111111111';
  const tokenAddresses = Array.from(
    { length: 7 },
    (_, index) => `TToken${index}`,
  );

  function selection() {
    const contractApproval = {
      accountId: TRON_ACCOUNT,
      networkId: TRON,
      contractAddress: SPENDER,
      approvals: tokenAddresses.map((tokenAddress) => ({
        networkId: TRON,
        tokenAddress,
        spenderAddress: SPENDER,
      })),
    } as unknown as IContractApproval;
    const selectedTokens: Record<string, boolean> = {};
    const tokenMap: Record<string, { price: string; info: IToken }> = {};
    tokenAddresses.forEach((tokenAddress) => {
      selectedTokens[
        approvalUtils.buildSelectedTokenKey({
          accountId: TRON_ACCOUNT,
          networkId: TRON,
          contractAddress: SPENDER,
          tokenAddress,
        })
      ] = true;
      tokenMap[
        approvalUtils.buildTokenMapKey({ networkId: TRON, tokenAddress })
      ] = {
        price: '1',
        info: {
          address: tokenAddress,
          decimals: 6,
          isNative: false,
          name: tokenAddress,
          symbol: tokenAddress,
        },
      };
    });
    return {
      selectedTokens,
      tokenMap,
      contractMap: {},
      approvals: [contractApproval],
    };
  }

  function queuedTokenAddresses() {
    const { unsignedTxQueue } = confirmParams() as {
      unsignedTxQueue: LinkedDeck<IUnsignedTxPro & IHasId>;
    };
    return unsignedTxQueue.toArray().map((queuedTx) => queuedTx.uuid);
  }

  it('builds a few at a time and keeps the order of the selection', async () => {
    let inFlight = 0;
    let maxInFlight = 0;
    mockPrepareSendConfirmUnsignedTx.mockImplementation(
      async ({ accountId, networkId, approveInfo }) => {
        inFlight += 1;
        maxInFlight = Math.max(maxInFlight, inFlight);
        const index = tokenAddresses.indexOf(approveInfo.tokenInfo.address);
        // Later txs answer sooner, so an order kept by arrival would differ.
        await new Promise((resolve) => {
          setTimeout(resolve, (tokenAddresses.length - index) * 3);
        });
        inFlight -= 1;
        return {
          uuid: approveInfo.tokenInfo.address,
          accountId,
          networkId,
          encodedTx: {},
          approveInfo,
        };
      },
    );
    const { result } = renderHook(() => useBulkRevoke());

    await act(async () => {
      await result.current.navigationToBulkRevokeProcess(selection());
    });
    await act(async () => {
      await new Promise((resolve) => {
        setTimeout(resolve, 0);
      });
    });

    expect(mockPrepareSendConfirmUnsignedTx).toHaveBeenCalledTimes(7);
    expect(maxInFlight).toBe(3);
    expect(queuedTokenAddresses()).toEqual(tokenAddresses);
    // No nonce is taken here: it is read when the tx is signed.
    mockPrepareSendConfirmUnsignedTx.mock.calls.forEach(([params]) => {
      expect(params).toMatchObject({ withoutNonce: true, withUuid: true });
    });
    expect(result.current.isBuildingRevokeTxs).toBe(false);
  });

  it('opens nothing when a tx cannot be built', async () => {
    mockPrepareSendConfirmUnsignedTx.mockImplementation(
      async ({ approveInfo }) => {
        if (approveInfo.tokenInfo.address === tokenAddresses[1]) {
          throw new OneKeyLocalError('build failed');
        }
        return { uuid: approveInfo.tokenInfo.address, encodedTx: {} };
      },
    );
    const { result } = renderHook(() => useBulkRevoke());

    let error: unknown;
    await act(async () => {
      try {
        await result.current.navigationToBulkRevokeProcess(selection());
      } catch (e) {
        error = e;
      }
    });

    expect((error as Error).message).toBe('build failed');
    expect(mockPush).not.toHaveBeenCalled();
    expect(mockPushOwnConfirmSheet).not.toHaveBeenCalled();
    expect(result.current.isBuildingRevokeTxs).toBe(false);
    // The rest of the selection is not built once one has failed.
    expect(mockPrepareSendConfirmUnsignedTx.mock.calls.length).toBeLessThan(7);
  });
});
