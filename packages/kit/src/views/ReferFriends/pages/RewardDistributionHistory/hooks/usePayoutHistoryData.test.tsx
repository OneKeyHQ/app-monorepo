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
});
