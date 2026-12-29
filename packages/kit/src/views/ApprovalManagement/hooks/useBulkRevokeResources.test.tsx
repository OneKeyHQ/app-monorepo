/** @jest-environment jsdom */
/*
yarn jest packages/kit/src/views/ApprovalManagement/hooks/useBulkRevokeResources.test.tsx

The claim on opening, the sign-in and what the page signs with are covered by
the page's own test (pages/BulkRevoke.test.tsx). Here: which revokes are read
as a group, and how its estimate is kept fresh until the signing starts.
*/
import { act, renderHook } from '@testing-library/react';

import type { IUnsignedTxPro } from '@onekeyhq/core/src/types';
import platformEnv from '@onekeyhq/shared/src/platformEnv';

import { useBulkRevokeResources } from './useBulkRevokeResources';

const mockPreActionsBeforeConfirm = jest.fn<Promise<unknown>, [unknown]>();
const mockEstimateBatchResourceFee = jest.fn<Promise<unknown>, [unknown]>();
let mockIsLoggedIn = false;

jest.mock('react-intl', () => {
  const intl = { formatMessage: ({ id }: { id: string }) => id };
  return { useIntl: () => intl };
});
jest.mock('@onekeyhq/components', () => ({
  Toast: { success: jest.fn(), error: jest.fn() },
}));
jest.mock('../../../components/OneKeyAuth/useOneKeyAuth', () => {
  const loginOneKeyId = jest.fn();
  return {
    useOneKeyAuth: () => ({ loginOneKeyId, isLoggedIn: mockIsLoggedIn }),
  };
});
jest.mock('../../Prime/components/oneKeyIdLoginToastUtils', () => ({
  showOneKeyIdLoginFailedToast: jest.fn(),
}));
jest.mock(
  '../../SignatureConfirm/components/TxFee/TxFeeSubsidyLoginNotice',
  () => ({ TRON_CLAIM_FAILED_MESSAGE: 'claim failed' }),
);
jest.mock('../../../background/instance/backgroundApiProxy', () => ({
  __esModule: true,
  default: {
    serviceSignatureConfirm: {
      preActionsBeforeConfirm: (params: unknown) =>
        mockPreActionsBeforeConfirm(params),
    },
    serviceGas: {
      estimateBatchResourceFee: (params: unknown) =>
        mockEstimateBatchResourceFee(params),
    },
    serviceNetwork: {
      // As the TRON vault has it.
      getVaultSettings: async () => ({ estimatedFeePollingInterval: 6 }),
    },
  },
}));

const TRON = 'tron--0x2b6653dc';
const tx = (uuid: string, accountId = 'hd-1--a', networkId = TRON) =>
  ({ uuid, accountId, networkId }) as unknown as IUnsignedTxPro;
const feeOf = (selfPaidFee: string) => ({ nativeSymbol: 'TRX', selfPaidFee });

const flush = () => act(async () => jest.advanceTimersByTimeAsync(0));
const afterSeconds = (seconds: number) =>
  act(async () => jest.advanceTimersByTimeAsync(seconds * 1000));

function renderResources(unsignedTxs: IUnsignedTxPro[], isNotStarted = true) {
  return renderHook(
    (props: { isNotStarted: boolean }) =>
      useBulkRevokeResources({ unsignedTxs, ...props }),
    { initialProps: { isNotStarted } },
  );
}

beforeEach(() => {
  jest.clearAllMocks();
  jest.useFakeTimers();
  mockIsLoggedIn = false;
  mockPreActionsBeforeConfirm.mockResolvedValue(undefined);
  mockEstimateBatchResourceFee.mockResolvedValue(feeOf('10'));
});
afterEach(() => {
  jest.useRealTimers();
  jest.restoreAllMocks();
});

describe('useBulkRevokeResources', () => {
  it('reads the revokes of each account that shares resources as one group', async () => {
    const first = [tx('a-1'), tx('a-2')];
    const second = [tx('b-1', 'hd-1--b')];
    const { result } = renderResources([
      first[0],
      tx('evm-1', 'hd-1--evm', 'evm--1'),
      second[0],
      first[1],
      // None of its revokes is signed.
      tx('w-1', 'watching--195--w'),
    ]);
    expect(result.current.isLoading).toBe(true);
    await flush();

    expect(result.current.groups).toEqual([
      expect.objectContaining({ accountId: 'hd-1--a', networkId: TRON }),
      expect.objectContaining({ accountId: 'hd-1--b', networkId: TRON }),
    ]);
    expect(result.current.isLoading).toBe(false);
    expect(mockPreActionsBeforeConfirm.mock.calls).toEqual([
      [expect.objectContaining({ accountId: 'hd-1--a', unsignedTxs: first })],
      [expect.objectContaining({ accountId: 'hd-1--b', unsignedTxs: second })],
    ]);
    expect(mockEstimateBatchResourceFee.mock.calls).toEqual([
      [{ accountId: 'hd-1--a', networkId: TRON, unsignedTxs: first }],
      [{ accountId: 'hd-1--b', networkId: TRON, unsignedTxs: second }],
    ]);
  });

  it('has nothing to read, or to wait for, without such revokes', async () => {
    const { result } = renderResources([tx('evm-1', 'hd-1--evm', 'evm--1')]);
    await flush();

    expect(result.current.groups).toEqual([]);
    expect(result.current.isLoading).toBe(false);
    expect(mockPreActionsBeforeConfirm).not.toHaveBeenCalled();
    expect(mockEstimateBatchResourceFee).not.toHaveBeenCalled();
  });

  it('keeps the estimate fresh until the signing starts, and claims only once', async () => {
    const { result, rerender } = renderResources([tx('a-1')]);
    await flush();
    expect(mockEstimateBatchResourceFee).toHaveBeenCalledTimes(1);

    mockEstimateBatchResourceFee.mockResolvedValue(feeOf('11'));
    await afterSeconds(6);
    expect(mockEstimateBatchResourceFee).toHaveBeenCalledTimes(2);
    expect(result.current.groups[0].resourceFee).toEqual(feeOf('11'));
    await afterSeconds(6);
    expect(mockEstimateBatchResourceFee).toHaveBeenCalledTimes(3);
    expect(mockPreActionsBeforeConfirm).toHaveBeenCalledTimes(1);

    rerender({ isNotStarted: false });
    await afterSeconds(60);
    expect(mockEstimateBatchResourceFee).toHaveBeenCalledTimes(3);
    expect(mockPreActionsBeforeConfirm).toHaveBeenCalledTimes(1);
  });

  it('leaves the last estimate on the page when a later one fails', async () => {
    const { result } = renderResources([tx('a-1')]);
    await flush();

    mockEstimateBatchResourceFee.mockRejectedValue(new Error('congested'));
    await afterSeconds(6);
    expect(mockEstimateBatchResourceFee).toHaveBeenCalledTimes(2);
    expect(result.current.groups[0].resourceFee).toEqual(feeOf('10'));
  });

  it('is done loading with nothing to show when the first estimate fails', async () => {
    mockPreActionsBeforeConfirm.mockRejectedValue(new Error('offline'));
    mockEstimateBatchResourceFee.mockRejectedValue(new Error('congested'));
    const { result } = renderResources([tx('a-1')]);
    await flush();

    expect(result.current.isLoading).toBe(false);
    expect(result.current.groups[0]).toMatchObject({
      isLoading: false,
      resourceFee: undefined,
    });
  });

  it('does not put an estimate that answers after the start over what was signed with', async () => {
    const { result, rerender } = renderResources([tx('a-1')]);
    await flush();

    let answerLate: (fee: unknown) => void = () => {};
    mockEstimateBatchResourceFee.mockReturnValue(
      new Promise((resolve) => {
        answerLate = resolve;
      }),
    );
    await afterSeconds(6);
    rerender({ isNotStarted: false });
    act(() =>
      result.current.setResourceFee(
        'hd-1--a__tron--0x2b6653dc',
        feeOf('12') as never,
      ),
    );
    await act(async () => answerLate(feeOf('99')));

    expect(result.current.groups[0].resourceFee).toEqual(feeOf('12'));
  });

  it('takes the rental on offer unless the group switched it off', async () => {
    const { result } = renderResources([tx('a-1'), tx('b-1', 'hd-1--b')]);
    await flush();
    const [first, second] = result.current.groups;
    expect(result.current.isRentalEnabled(first.key)).toBe(true);

    act(() => result.current.setRentalEnabled(first.key, false));
    expect(result.current.isRentalEnabled(first.key)).toBe(false);
    expect(result.current.isRentalEnabled(second.key)).toBe(true);
    expect(result.current.groups.map((group) => group.isRentalEnabled)).toEqual(
      [false, true],
    );

    act(() => result.current.setRentalEnabled(first.key, true));
    expect(result.current.isRentalEnabled(first.key)).toBe(true);
  });

  describe('the sign-in for free energy', () => {
    beforeEach(() => {
      mockPreActionsBeforeConfirm.mockResolvedValue({
        tronResourceLoginTxUuid: 'a-1',
      });
    });

    it('is offered to a guest whose account can claim', async () => {
      const { result } = renderResources([tx('a-1')]);
      expect(result.current.signIn).toBeUndefined();
      await flush();
      expect(result.current.signIn).toEqual(expect.any(Function));
    });

    it('is not offered when no account can claim', async () => {
      mockPreActionsBeforeConfirm.mockResolvedValue(undefined);
      const { result } = renderResources([tx('a-1')]);
      await flush();
      expect(result.current.signIn).toBeUndefined();
    });

    it('is not offered to a member', async () => {
      mockIsLoggedIn = true;
      const { result } = renderResources([tx('a-1')]);
      await flush();
      expect(result.current.signIn).toBeUndefined();
    });

    it('is not offered in the extension popup, which the sign-in would close', async () => {
      jest.replaceProperty(platformEnv, 'isExtensionUiPopup', true);
      const { result } = renderResources([tx('a-1')]);
      await flush();
      expect(result.current.signIn).toBeUndefined();
    });

    it('is gone once the signing has started', async () => {
      const { result, rerender } = renderResources([tx('a-1')]);
      await flush();
      rerender({ isNotStarted: false });
      expect(result.current.signIn).toBeUndefined();
    });
  });
});
