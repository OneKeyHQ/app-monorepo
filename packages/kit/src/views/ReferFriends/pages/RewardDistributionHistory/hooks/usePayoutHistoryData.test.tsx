/**
 * @jest-environment jsdom
 */

import { act, render, renderHook, screen } from '@testing-library/react';

import type { IInviteSummary } from '@onekeyhq/shared/src/referralCode/type';

import { usePayoutHistoryData } from './usePayoutHistoryData';

let mockIsFocused = true;

jest.mock('@react-navigation/core', () => ({
  useIsFocused: () => mockIsFocused,
}));

const mockGetInvitePaidList = jest.fn<Promise<{ items: unknown[] }>, []>();
const mockGetSummaryInfo = jest.fn<Promise<IInviteSummary>, []>();

jest.mock('@onekeyhq/kit/src/background/instance/backgroundApiProxy', () => ({
  __esModule: true,
  default: {
    serviceReferralCode: {
      getInvitePaidList: () => mockGetInvitePaidList(),
      getSummaryInfo: () => mockGetSummaryInfo(),
    },
  },
}));

let mockRowFetchSummaryInfo: (() => Promise<void>) | undefined;

jest.mock('../components/InviteWithdrawAddressRow', () => ({
  InviteWithdrawAddressRow: ({
    summaryInfo,
    fetchSummaryInfo,
  }: {
    summaryInfo: { withdrawAddresses: { address: string }[] };
    fetchSummaryInfo: () => Promise<void>;
  }) => {
    mockRowFetchSummaryInfo = fetchSummaryInfo;
    return (
      <div data-testid="address-row">
        {summaryInfo.withdrawAddresses[0]?.address}
      </div>
    );
  },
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

describe('usePayoutHistoryData (web)', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockIsFocused = true;
    mockGetInvitePaidList.mockResolvedValue({ items: [] });
  });

  it('keeps the address row from the invite home when the summary request fails', async () => {
    mockGetSummaryInfo.mockRejectedValue(new Error('network'));
    const { result } = renderHook(() =>
      usePayoutHistoryData(summary('0xhome')),
    );
    await flush();

    render(<>{result.current.listHeader}</>);
    expect(screen.getByTestId('address-row').textContent).toBe('0xhome');
  });

  it('reloads the summary on refresh, so a failed first load can recover', async () => {
    mockGetSummaryInfo.mockRejectedValueOnce(new Error('network'));
    const { result } = renderHook(() => usePayoutHistoryData());
    await flush();
    expect(result.current.listHeader).toBeNull();

    mockGetSummaryInfo.mockResolvedValueOnce(summary('0xfresh'));
    act(() => {
      result.current.onRefresh();
    });
    await flush();

    expect(mockGetSummaryInfo).toHaveBeenCalledTimes(2);
    render(<>{result.current.listHeader}</>);
    expect(screen.getByTestId('address-row').textContent).toBe('0xfresh');
  });

  it('reloads the summary when the page regains focus', async () => {
    mockGetSummaryInfo.mockRejectedValueOnce(new Error('network'));
    const { result, rerender } = renderHook(() => usePayoutHistoryData());
    await flush();
    expect(result.current.listHeader).toBeNull();
    // Being focused from the mount does not fetch twice.
    expect(mockGetSummaryInfo).toHaveBeenCalledTimes(1);

    mockGetSummaryInfo.mockResolvedValue(summary('0xfocus'));
    mockIsFocused = false;
    rerender();
    mockIsFocused = true;
    rerender();
    await flush();
    expect(mockGetSummaryInfo).toHaveBeenCalledTimes(2);
    render(<>{result.current.listHeader}</>);
    expect(screen.getByTestId('address-row').textContent).toBe('0xfocus');
  });

  it('keeps the address saved during a slow first load', async () => {
    let resolveFirstSummary: (value: IInviteSummary) => void = () => {};
    let resolveList: (value: { items: unknown[] }) => void = () => {};
    mockGetSummaryInfo.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          resolveFirstSummary = resolve;
        }),
    );
    mockGetInvitePaidList.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          resolveList = resolve;
        }),
    );
    const { result } = renderHook(() => usePayoutHistoryData(summary('0xA')));
    const { rerender } = render(<>{result.current.listHeader}</>);

    // The address is edited while the first summary and the list are pending.
    mockGetSummaryInfo.mockResolvedValueOnce(summary('0xB'));
    await act(async () => {
      await mockRowFetchSummaryInfo?.();
    });
    // The summary requested before the edit arrives late with the old address.
    await act(async () => {
      resolveFirstSummary(summary('0xA'));
      resolveList({ items: [] });
      await Promise.resolve();
    });
    await flush();

    rerender(<>{result.current.listHeader}</>);
    expect(screen.getByTestId('address-row').textContent).toBe('0xB');
  });
});
