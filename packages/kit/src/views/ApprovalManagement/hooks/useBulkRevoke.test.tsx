/** @jest-environment jsdom */

import { act, renderHook } from '@testing-library/react';

import type { IUnsignedTxPro } from '@onekeyhq/core/src/types';

import { useBulkRevoke } from './useBulkRevoke';

import type { IHasId } from '../../../hooks/useLinkedList';

const mockPush = jest.fn<void, unknown[]>();
const mockPushOwnConfirmSheet = jest.fn<void, unknown[]>();
const mockPreActionsBeforeConfirm = jest.fn<Promise<unknown>, unknown[]>();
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
  defaultLogger: {},
}));
jest.mock('../../../background/instance/backgroundApiProxy', () => ({
  __esModule: true,
  default: {
    serviceSignatureConfirm: {
      preActionsBeforeConfirm: (...args: unknown[]) =>
        mockPreActionsBeforeConfirm(...args),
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

beforeEach(() => {
  mockPush.mockReset();
  mockPushOwnConfirmSheet.mockReset();
  mockPreActionsBeforeConfirm.mockReset();
  mockPreActionsBeforeConfirm.mockResolvedValue(undefined);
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

    await act(async () => {
      const first = result.current.navigationToOneByOneRevoke({ unsignedTxs });
      const second = result.current.navigationToOneByOneRevoke({
        unsignedTxs,
      });
      finishClaim(undefined);
      await Promise.all([first, second]);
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
    unmount();
    await act(async () => {
      finishClaim({ isTronResourceAutoClaimed: true });
      await opening;
    });

    expect(mockPush).not.toHaveBeenCalled();
    expect(mockPushOwnConfirmSheet).not.toHaveBeenCalled();
  });
});
