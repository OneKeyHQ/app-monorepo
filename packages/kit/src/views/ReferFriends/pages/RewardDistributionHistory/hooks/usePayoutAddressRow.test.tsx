/**
 * @jest-environment jsdom
 */
/* eslint-disable import/first */

if (typeof globalThis.requestIdleCallback === 'undefined') {
  (globalThis as any).requestIdleCallback = (cb: () => void) =>
    setTimeout(cb, 0);
  (globalThis as any).cancelIdleCallback = (id: number) => clearTimeout(id);
}

import { act, render, renderHook, screen } from '@testing-library/react';

const mockGetSummaryInfo = jest.fn<Promise<unknown>, []>();

jest.mock('@onekeyhq/shared/src/platformEnv', () => ({
  __esModule: true,
  default: {
    isNative: false,
    isDesktop: false,
    isWeb: true,
    isRuntimeBrowser: true,
    isRuntimeChrome: false,
  },
}));

jest.mock('@onekeyhq/kit/src/hooks/useRouteIsFocused', () => ({
  useRouteIsFocused: () => true,
  useRouteIsFocusedWhenEnabled: () => true,
}));

jest.mock('@onekeyhq/components', () => {
  const deferredPromiseModule = require('../../../../../../../components/src/hooks/useDeferredPromise');
  const netInfoModule = require('../../../../../../../components/src/hooks/useNetInfo');
  return {
    __esModule: true,
    getCurrentVisibilityState: () => true,
    onVisibilityStateChange: () => () => {},
    useDeferredPromise: deferredPromiseModule.useDeferredPromise,
    useNetInfo: netInfoModule.useNetInfo,
  };
});

jest.mock('@onekeyhq/kit/src/background/instance/backgroundApiProxy', () => ({
  __esModule: true,
  default: {
    serviceReferralCode: { getSummaryInfo: () => mockGetSummaryInfo() },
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

import type { IInviteSummary } from '@onekeyhq/shared/src/referralCode/type';

import { usePayoutAddressRow } from './usePayoutAddressRow';

const summary = (address: string) =>
  ({
    withdrawAddresses: [{ networkId: 'evm--1', address }],
  }) as unknown as IInviteSummary;

async function flush() {
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
}

describe('usePayoutAddressRow', () => {
  it.each([
    ['an IndexedDB abort', new DOMException('aborted', 'AbortError')],
    ['a request failure', new Error('network')],
  ])('keeps the shown address after %s', async (_name, error) => {
    mockGetSummaryInfo.mockResolvedValueOnce(summary('0xfresh'));
    const { result } = renderHook(() => usePayoutAddressRow(summary('0xhome')));
    await flush();

    mockGetSummaryInfo.mockRejectedValueOnce(error);
    await act(async () => {
      await result.current.reloadAddress();
    });
    await flush();

    render(<>{result.current.addressRow}</>);
    expect(screen.getByTestId('address-row').textContent).toBe('0xfresh');
    expect(result.current.isAddressSettled).toBe(true);
  });
});
