/** @jest-environment jsdom */
/*
yarn jest packages/kit/src/views/ApprovalManagement/hooks/useBulkRevokeResources.test.tsx

The claim on opening, the sign-in and what the page signs with are covered by
the page's own test (pages/BulkRevoke.test.tsx). Here: which revokes are read
as a group, and how its estimate is kept fresh until the signing starts.
*/
import { act, renderHook } from '@testing-library/react';

import { Toast } from '@onekeyhq/components';
import type { IUnsignedTxPro } from '@onekeyhq/core/src/types';
import platformEnv from '@onekeyhq/shared/src/platformEnv';

import { useBulkRevokeResources } from './useBulkRevokeResources';

const mockPreActionsBeforeConfirm = jest.fn<Promise<unknown>, [unknown]>();
const mockEstimateBatchResourceFee = jest.fn<Promise<unknown>, [unknown]>();
const mockFetchTokensDetails = jest.fn<Promise<unknown>, [unknown]>();
const mockLoginOneKeyId = jest.fn<Promise<unknown>, [unknown]>();
const mockStepFailed = jest.fn<void, [unknown]>();
let mockIsLoggedIn = false;

jest.mock('react-intl', () => {
  const intl = { formatMessage: ({ id }: { id: string }) => id };
  return { useIntl: () => intl };
});
jest.mock('@onekeyhq/components', () => ({
  Toast: { success: jest.fn(), error: jest.fn() },
}));
jest.mock('@onekeyhq/shared/src/logger/logger', () => ({
  defaultLogger: {
    approval: {
      revoke: { stepFailed: (params: unknown) => mockStepFailed(params) },
    },
  },
}));
jest.mock('../../../components/OneKeyAuth/useOneKeyAuth', () => {
  // Stable, as the real hook's is.
  const loginOneKeyId = (params: unknown) => mockLoginOneKeyId(params);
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
    serviceToken: {
      getNativeTokenAddress: async () => '',
      fetchTokensDetails: (params: unknown) => mockFetchTokensDetails(params),
    },
  },
}));

const TRON = 'tron--0x2b6653dc';
const tx = (uuid: string, accountId = 'hd-1--a', networkId = TRON) =>
  ({ uuid, accountId, networkId }) as unknown as IUnsignedTxPro;
const feeOf = (selfPaidFee: string) => ({ nativeSymbol: 'TRX', selfPaidFee });
// A group that is short of energy, with a rental on offer for it.
const feeWithRental = (payAmount: string, paySymbol = 'TRX') => ({
  ...feeOf('10'),
  rental: {
    rentalInfo: { isResourceRentalNeeded: true },
    payAmount,
    paySymbol,
    payPrice: '0.25',
    feeAfterRental: '0.3',
    paymentReserve: '0.35',
  },
});
const GROUP_A = 'hd-1--a__tron--0x2b6653dc';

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
  mockLoginOneKeyId.mockResolvedValue(undefined);
  mockPreActionsBeforeConfirm.mockResolvedValue(undefined);
  mockEstimateBatchResourceFee.mockResolvedValue(feeOf('10'));
  // Unless a test says what the account holds, its balance is not read.
  mockFetchTokensDetails.mockResolvedValue([]);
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
    act(() => result.current.setResourceFee(GROUP_A, feeOf('12') as never));
    await act(async () => answerLate(feeOf('99')));

    expect(result.current.groups[0].resourceFee).toEqual(feeOf('12'));
  });

  it('shows the rental on offer as taken unless the group switched it off', async () => {
    const { result } = renderResources([tx('a-1'), tx('b-1', 'hd-1--b')]);
    await flush();
    const [first] = result.current.groups;

    act(() => result.current.setRentalEnabled(first.key, false));
    expect(result.current.groups.map((group) => group.isRentalEnabled)).toEqual(
      [false, true],
    );

    act(() => result.current.setRentalEnabled(first.key, true));
    expect(result.current.groups.map((group) => group.isRentalEnabled)).toEqual(
      [true, true],
    );
  });

  // The signing loop runs long after the page drew itself: it orders on the
  // terms that were on the page when start or retry was pressed.
  describe('the rental a run is started with', () => {
    it('is what the page shows for each group at that press, and nothing before it', async () => {
      mockEstimateBatchResourceFee.mockImplementation(async (params) =>
        (params as { accountId: string }).accountId === 'hd-1--a'
          ? feeWithRental('5')
          : feeWithRental('1.5', 'USDT'),
      );
      const { result } = renderResources([tx('a-1'), tx('b-1', 'hd-1--b')]);
      await flush();
      const [first, second] = result.current.groups;
      expect(result.current.getAcceptedRental(first.key)).toBeUndefined();

      act(() => result.current.acceptRentals());

      // 5 TRX for the order and the 0.3 TRX that still burns; the order
      // paid in another token leaves only the burn to the native balance.
      expect(result.current.getAcceptedRental(first.key)).toEqual({
        paySymbol: 'TRX',
        payAmount: '5',
        nativeCost: '5.3',
      });
      expect(result.current.getAcceptedRental(second.key)).toEqual({
        paySymbol: 'USDT',
        payAmount: '1.5',
        nativeCost: '0.3',
      });
    });

    it('is none for a group that switched it off or was shown no offer', async () => {
      mockEstimateBatchResourceFee.mockImplementation(async (params) =>
        (params as { accountId: string }).accountId === 'hd-1--a'
          ? feeWithRental('5')
          : feeOf('10'),
      );
      const { result } = renderResources([tx('a-1'), tx('b-1', 'hd-1--b')]);
      await flush();
      const [first, second] = result.current.groups;

      act(() => result.current.setRentalEnabled(first.key, false));
      act(() => result.current.acceptRentals());

      expect(result.current.getAcceptedRental(first.key)).toBeUndefined();
      expect(result.current.getAcceptedRental(second.key)).toBeUndefined();
    });

    it('stays as accepted when the page shows another quote later, until the next press', async () => {
      mockEstimateBatchResourceFee.mockResolvedValue(feeWithRental('5'));
      const { result, rerender } = renderResources([tx('a-1')]);
      await flush();
      act(() => result.current.acceptRentals());
      rerender({ isNotStarted: false });

      // What the loop found at the group's turn.
      act(() =>
        result.current.setResourceFee(GROUP_A, feeWithRental('5.5') as never),
      );
      expect(result.current.getAcceptedRental(GROUP_A)).toMatchObject({
        payAmount: '5',
      });

      // Retry.
      act(() => result.current.acceptRentals());
      expect(result.current.getAcceptedRental(GROUP_A)).toMatchObject({
        payAmount: '5.5',
        nativeCost: '5.8',
      });
    });
  });

  describe('what the group is signed with', () => {
    beforeEach(() => {
      mockPreActionsBeforeConfirm.mockResolvedValue({
        isTronResourceAutoClaimed: true,
        txOriginalFee: { totalNative: '13.5', totalFiat: '3.375' },
      });
    });

    it('keeps what free energy saved next to an estimate for the same revokes', async () => {
      const { result } = renderResources([tx('a-1'), tx('a-2')]);
      await flush();
      expect(result.current.groups[0].claimedOriginalFee).toBe('13.5');

      act(() =>
        result.current.setResourceFee(GROUP_A, feeOf('3') as never, [
          'a-1',
          'a-2',
        ]),
      );

      expect(result.current.groups[0]).toMatchObject({
        resourceFee: feeOf('3'),
        claimedOriginalFee: '13.5',
      });
    });

    // The baseline was read for every revoke of the group: next to the fee
    // of the ones left on a retry it would overstate what was saved.
    it('drops what free energy saved once the estimate is for fewer revokes', async () => {
      const { result } = renderResources([tx('a-1'), tx('a-2')]);
      await flush();

      act(() =>
        result.current.setResourceFee(GROUP_A, feeOf('1.5') as never, ['a-2']),
      );

      expect(result.current.groups[0]).toMatchObject({
        resourceFee: feeOf('1.5'),
        claimedOriginalFee: undefined,
      });
    });

    it('takes an estimate that no longer holds off the page', async () => {
      const { result } = renderResources([tx('a-1')]);
      await flush();
      expect(result.current.groups[0].resourceFee).toEqual(feeOf('10'));

      act(() => result.current.setResourceFee(GROUP_A, undefined, ['a-1']));

      expect(result.current.groups[0].resourceFee).toBeUndefined();
    });
  });

  it('keeps what failed when the claim or the estimate does not answer', async () => {
    const offline = new Error('offline');
    const congested = new Error('congested');
    mockPreActionsBeforeConfirm.mockRejectedValue(offline);
    mockEstimateBatchResourceFee.mockRejectedValue(congested);
    renderResources([tx('a-1')]);
    await flush();

    expect(mockStepFailed.mock.calls).toEqual([
      [{ step: 'groupClaim', networkId: TRON, error: offline }],
      [{ step: 'groupEstimateForDisplay', networkId: TRON, error: congested }],
    ]);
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

    // The start is held back while the page is loading: started now, the
    // group would rent the energy that is about to be delivered for free.
    it('keeps the page loading until the claim made after it is answered', async () => {
      let deliver: (claim: unknown) => void = () => {};
      mockEstimateBatchResourceFee.mockResolvedValue(feeWithRental('5'));
      const { result } = renderResources([tx('a-1')]);
      await flush();
      expect(result.current.isLoading).toBe(false);

      mockPreActionsBeforeConfirm.mockReturnValue(
        new Promise((resolve) => {
          deliver = resolve;
        }),
      );
      let signingIn: Promise<void> | undefined;
      act(() => {
        signingIn = result.current.signIn?.();
      });
      expect(result.current.isLoading).toBe(true);
      await flush();
      // Signed in, and the claim is on its way.
      expect(mockPreActionsBeforeConfirm).toHaveBeenCalledTimes(2);
      expect(result.current.isLoading).toBe(true);

      mockEstimateBatchResourceFee.mockResolvedValue(feeOf('0.3'));
      await act(async () => {
        deliver({ isTronResourceAutoClaimed: true });
        await signingIn;
      });

      expect(result.current.isLoading).toBe(false);
      expect(result.current.groups[0].resourceFee).toEqual(feeOf('0.3'));
      expect(Toast.success).toHaveBeenCalledTimes(1);
    });

    it('is done loading when the sign-in does not go through', async () => {
      mockLoginOneKeyId.mockRejectedValue(new Error('cancelled'));
      const { result } = renderResources([tx('a-1')]);
      await flush();

      await act(async () => result.current.signIn?.());

      expect(result.current.isLoading).toBe(false);
      expect(mockPreActionsBeforeConfirm).toHaveBeenCalledTimes(1);
    });
  });

  // Known on opening, so it is said before the start rather than at the
  // group's turn. The checks at its turn stay the last word.
  describe('what a group is short of before the start', () => {
    const holds = (balanceOf: (accountId: string) => string) =>
      mockFetchTokensDetails.mockImplementation(async (params) => [
        {
          balanceParsed: balanceOf((params as { accountId: string }).accountId),
        },
      ]);
    const SHORT_BY_7_76 = { fillUpAmount: '7.76', symbol: 'TRX' };

    it('says what to top up, and holds the start when nothing else can be signed', async () => {
      holds(() => '2.24');
      const { result } = renderResources([
        tx('a-1'),
        tx('a-2'),
        // None of its revokes is signed.
        tx('w-1', 'watching--195--w'),
      ]);
      await flush();

      expect(result.current.groups[0].shortfall).toEqual(SHORT_BY_7_76);
      expect(result.current.startBlockedBy).toEqual(SHORT_BY_7_76);
      expect(mockFetchTokensDetails).toHaveBeenCalledWith({
        accountId: 'hd-1--a',
        networkId: TRON,
        contractList: [''],
      });
    });

    it.each([
      ['on another network', tx('evm-1', 'hd-1--evm', 'evm--1')],
      ['of an account that can pay', tx('b-1', 'hd-1--b')],
    ])('leaves the start open for a revoke %s', async (_, other) => {
      holds((accountId) => (accountId === 'hd-1--a' ? '2.24' : '20'));
      const { result } = renderResources([tx('a-1'), other]);
      await flush();

      expect(result.current.groups[0].shortfall).toEqual(SHORT_BY_7_76);
      expect(result.current.startBlockedBy).toBeUndefined();
    });

    it('follows the rental switch', async () => {
      // The rental takes 3 + 0.3 + 0.35 TRX. Without it the group burns 10.
      mockEstimateBatchResourceFee.mockResolvedValue(feeWithRental('3'));
      holds(() => '5');
      const { result } = renderResources([tx('a-1')]);
      await flush();
      expect(result.current.groups[0].shortfall).toBeUndefined();
      expect(result.current.startBlockedBy).toBeUndefined();

      act(() => result.current.setRentalEnabled(GROUP_A, false));

      expect(result.current.groups[0].shortfall).toEqual({
        fillUpAmount: '5',
        symbol: 'TRX',
      });
      expect(result.current.startBlockedBy).toEqual({
        fillUpAmount: '5',
        symbol: 'TRX',
      });
    });

    it.each([
      ['is not there', async () => []],
      ['cannot be read', () => Promise.reject(new Error('offline'))],
    ])('says nothing when the balance %s', async (_, read) => {
      mockFetchTokensDetails.mockImplementation(read);
      const { result } = renderResources([tx('a-1')]);
      await flush();

      expect(result.current.groups[0].resourceFee).toEqual(feeOf('10'));
      expect(result.current.groups[0].shortfall).toBeUndefined();
      expect(result.current.startBlockedBy).toBeUndefined();
      expect(result.current.isLoading).toBe(false);
    });

    it('opens the start once a later reading covers the group', async () => {
      holds(() => '2.24');
      const { result } = renderResources([tx('a-1')]);
      await flush();
      expect(result.current.startBlockedBy).toEqual(SHORT_BY_7_76);

      holds(() => '20');
      await afterSeconds(6);

      expect(result.current.groups[0].shortfall).toBeUndefined();
      expect(result.current.startBlockedBy).toBeUndefined();
    });

    it('stops holding the start when a later reading fails', async () => {
      holds(() => '2.24');
      const { result } = renderResources([tx('a-1')]);
      await flush();

      mockFetchTokensDetails.mockRejectedValue(new Error('offline'));
      await afterSeconds(6);

      expect(result.current.groups[0].shortfall).toBeUndefined();
      expect(result.current.startBlockedBy).toBeUndefined();
      expect(mockStepFailed).toHaveBeenCalledWith(
        expect.objectContaining({ step: 'nativeBalanceForDisplay' }),
      );
    });

    it('stops holding the start when a later estimate fails, until one answers again', async () => {
      holds(() => '2.24');
      const { result } = renderResources([tx('a-1')]);
      await flush();
      expect(result.current.startBlockedBy).toEqual(SHORT_BY_7_76);

      mockEstimateBatchResourceFee.mockRejectedValue(new Error('congested'));
      await afterSeconds(6);

      // The last estimate stays on the page, and says nothing of the
      // balance that was read next to the one that failed.
      expect(result.current.groups[0].resourceFee).toEqual(feeOf('10'));
      expect(result.current.groups[0].shortfall).toBeUndefined();
      expect(result.current.startBlockedBy).toBeUndefined();

      mockEstimateBatchResourceFee.mockResolvedValue(feeOf('10'));
      await afterSeconds(6);

      expect(result.current.startBlockedBy).toEqual(SHORT_BY_7_76);
    });

    it('does not hold the start on the estimate from before a claim when the one after it fails', async () => {
      mockPreActionsBeforeConfirm.mockResolvedValue({
        tronResourceLoginTxUuid: 'a-1',
      });
      holds(() => '2.24');
      const { result } = renderResources([tx('a-1')]);
      await flush();
      expect(result.current.startBlockedBy).toEqual(SHORT_BY_7_76);

      // Signed in: the energy is delivered, the balance is read, and the
      // estimate that would count the energy does not answer.
      mockPreActionsBeforeConfirm.mockResolvedValue({
        isTronResourceAutoClaimed: true,
      });
      mockEstimateBatchResourceFee.mockRejectedValue(new Error('congested'));
      await act(async () => {
        await result.current.signIn?.();
      });

      expect(mockFetchTokensDetails).toHaveBeenCalledTimes(2);
      expect(result.current.groups[0].shortfall).toBeUndefined();
      expect(result.current.startBlockedBy).toBeUndefined();
      expect(result.current.isLoading).toBe(false);
    });

    it('says nothing once the signing has started', async () => {
      holds(() => '2.24');
      const { result, rerender } = renderResources([tx('a-1')]);
      await flush();

      rerender({ isNotStarted: false });

      expect(result.current.groups[0].shortfall).toBeUndefined();
      expect(result.current.startBlockedBy).toBeUndefined();
    });
  });
});
