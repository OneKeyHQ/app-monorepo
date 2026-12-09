/**
 * @jest-environment jsdom
 */

import { act, render, renderHook, screen } from '@testing-library/react';

import type { IPromiseResultOptions } from '@onekeyhq/kit/src/hooks/usePromiseResult';
import type { IInviteSummary } from '@onekeyhq/shared/src/referralCode/type';

import { usePayoutHistoryData } from './usePayoutHistoryData';
import { usePayoutHistoryData as usePayoutHistoryDataNative } from './usePayoutHistoryData.native';

const mockGetInvitePaidList = jest.fn<Promise<{ items: unknown[] }>, []>();
const mockRunSummary = jest.fn<Promise<void>, []>();
let mockSummaryOptions: IPromiseResultOptions<IInviteSummary> | undefined;
let mockSummaryResult: IInviteSummary | undefined;

jest.mock('@onekeyhq/kit/src/background/instance/backgroundApiProxy', () => ({
  __esModule: true,
  default: {
    serviceReferralCode: {
      getInvitePaidList: () => mockGetInvitePaidList(),
    },
  },
}));

// usePromiseResult owns the request rules (latest request wins, refetch on
// focus, keep the result on error) and has its own tests; these cover how
// the payout history wires it.
jest.mock('@onekeyhq/kit/src/hooks/usePromiseResult', () => ({
  usePromiseResult: (
    _method: unknown,
    _deps: unknown,
    options: IPromiseResultOptions<IInviteSummary>,
  ) => {
    mockSummaryOptions = options;
    return {
      result: mockSummaryResult ?? options.initResult,
      run: mockRunSummary,
    };
  },
}));

jest.mock('../components/InviteWithdrawAddressRow', () => ({
  InviteWithdrawAddressRow: ({
    summaryInfo,
  }: {
    summaryInfo: { withdrawAddresses: { address: string }[] };
  }) => (
    <div data-testid="address-row">
      {summaryInfo.withdrawAddresses[0]?.address}
    </div>
  ),
}));

const summary = (address: string) =>
  ({
    withdrawAddresses: [{ networkId: 'evm--1', address }],
  }) as unknown as IInviteSummary;

async function flush() {
  await act(async () => {
    await Promise.resolve();
    await Promise.resolve();
  });
}

describe('usePayoutHistoryData', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockSummaryOptions = undefined;
    mockSummaryResult = undefined;
    mockGetInvitePaidList.mockResolvedValue({ items: [] });
    mockRunSummary.mockResolvedValue();
  });

  it('shows the address row from the invite home and keeps it fresh', async () => {
    const { result } = renderHook(() =>
      usePayoutHistoryData(summary('0xhome')),
    );
    await flush();

    render(<>{result.current.listHeader}</>);
    expect(screen.getByTestId('address-row').textContent).toBe('0xhome');
    expect(mockSummaryOptions).toMatchObject({
      initResult: summary('0xhome'),
      keepResultIfError: true,
      revalidateOnFocus: true,
    });
  });

  it('reloads the list and the address on refresh', async () => {
    const { result } = renderHook(() => usePayoutHistoryData());
    await flush();
    expect(mockGetInvitePaidList).toHaveBeenCalledTimes(1);

    act(() => {
      result.current.onRefresh();
    });
    await flush();

    expect(mockGetInvitePaidList).toHaveBeenCalledTimes(2);
    expect(mockRunSummary).toHaveBeenCalledTimes(1);
  });

  it('mounts the native list once the address row has settled', async () => {
    const { result } = renderHook(() => usePayoutHistoryDataNative());
    await flush();
    // The list has loaded, the address has not.
    expect(result.current.items).toEqual([]);
    expect(result.current.isListReady).toBe(false);

    act(() => {
      mockSummaryOptions?.onIsLoadingChange?.(false);
    });
    expect(result.current.isListReady).toBe(true);

    // A later reload of the address does not unmount the list.
    act(() => {
      mockSummaryOptions?.onIsLoadingChange?.(true);
    });
    expect(result.current.isListReady).toBe(true);
  });

  it('mounts the native list with the list when the invite home passed the address', async () => {
    const { result } = renderHook(() =>
      usePayoutHistoryDataNative(summary('0xhome')),
    );
    await flush();
    expect(result.current.isListReady).toBe(true);
  });
});
