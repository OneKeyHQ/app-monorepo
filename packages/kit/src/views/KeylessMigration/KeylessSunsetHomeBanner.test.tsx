/** @jest-environment jsdom */

import type { ReactNode } from 'react';

import { act, render, renderHook, screen } from '@testing-library/react';

import {
  useKeylessSunset,
  useKeylessSunsetNotice,
} from '@onekeyhq/kit/src/components/KeylessWallet/useKeylessSunset';
import {
  EKeylessSunsetPhase,
  type IKeylessSunsetConfig,
} from '@onekeyhq/shared/types/setting';

import { KeylessSunsetHomeBanner } from './KeylessSunsetHomeBanner';

let mockWalletId: string | undefined;
let mockConfig: IKeylessSunsetConfig | undefined;
let mockOverride: EKeylessSunsetPhase | 'remote';
let mockOnActive: (() => void) | undefined;

jest.mock('@onekeyhq/kit/src/hooks/useHandleAppStateActive', () => ({
  useHandleAppStateActive: (handler?: () => void) => {
    mockOnActive = handler;
  },
}));
jest.mock('react-intl', () => ({ useIntl: () => ({ locale: 'zh-CN' }) }));
jest.mock('@onekeyhq/components', () => ({
  YStack: ({ children, testID }: { children: ReactNode; testID?: string }) => (
    <div data-testid={testID}>{children}</div>
  ),
  XStack: ({ children }: { children: ReactNode }) => children,
  SizableText: ({ children }: { children: ReactNode }) => (
    <span>{children}</span>
  ),
  Icon: () => null,
  Button: 'button',
}));
jest.mock('@onekeyhq/kit/src/states/jotai/contexts/accountSelector', () => ({
  useActiveAccount: () => ({ activeAccount: { wallet: { id: mockWalletId } } }),
}));
jest.mock('@onekeyhq/kit-bg/src/states/jotai/atoms', () => ({
  useSettingsPersistAtom: () => [{ keylessSunsetConfig: mockConfig }],
  useDevSettingsPersistAtom: () => [
    { enabled: true, settings: { keylessSunsetPhaseOverride: mockOverride } },
  ],
}));

describe('KeylessSunsetHomeBanner', () => {
  beforeEach(() => {
    mockWalletId = 'hd-keyless-1';
    mockConfig = undefined;
    mockOverride = 'remote';
  });

  describe('countdown', () => {
    const day = 86_400_000;
    beforeEach(() => {
      jest.useFakeTimers();
      mockConfig = {
        phase: EKeylessSunsetPhase.RecoveryOnly,
        sunsetTimestamp: Date.now() + day + 1000,
      };
    });
    afterEach(() => {
      jest.useRealTimers();
    });

    it('updates the mounted banner at each day boundary and stops at zero', () => {
      render(<KeylessSunsetHomeBanner />);
      act(() => jest.advanceTimersByTime(999));
      expect(screen.getByText(/2 天后下线/)).toBeTruthy();
      act(() => jest.advanceTimersByTime(1));
      expect(screen.getByText(/1 天后下线/)).toBeTruthy();
      act(() => jest.advanceTimersByTime(day));
      expect(screen.getByText(/0 天后下线/)).toBeTruthy();
      expect(jest.getTimerCount()).toBe(0);
    });

    it('resyncs on foreground and cancels the rescheduled timer on unmount', () => {
      const view = render(<KeylessSunsetHomeBanner />);
      expect(screen.getByText(/2 天后下线/)).toBeTruthy();
      jest.setSystemTime(Date.now() + 5000);
      act(() => mockOnActive?.());
      expect(screen.getByText(/1 天后下线/)).toBeTruthy();
      expect(jest.getTimerCount()).toBe(1);
      view.unmount();
      expect(jest.getTimerCount()).toBe(0);
    });

    it('replaces the deadline timer and clears it when the wallet or phase changes', () => {
      const { result, rerender } = renderHook(
        (id: string) => useKeylessSunsetNotice(id),
        { initialProps: 'hd-keyless-1' },
      );
      expect(jest.getTimerCount()).toBe(1);
      mockConfig = {
        phase: EKeylessSunsetPhase.RecoveryOnly,
        sunsetTimestamp: Date.now() + 2000,
      };
      rerender('hd-keyless-1');
      expect(result.current?.title).toContain('1 天后下线');
      expect(jest.getTimerCount()).toBe(1);
      rerender('hd-1');
      expect(jest.getTimerCount()).toBe(0);
      rerender('hd-keyless-1');
      expect(jest.getTimerCount()).toBe(1);
      mockOverride = EKeylessSunsetPhase.Retired;
      rerender('hd-keyless-1');
      expect(jest.getTimerCount()).toBe(0);
    });
  });

  it.each([
    [EKeylessSunsetPhase.RecoveryOnly, 'Keyless 钱包即将下线', true],
    [EKeylessSunsetPhase.Retired, 'Keyless 钱包已下线', false],
  ] as const)('shows only a warning in %s', (phase, title, canRecover) => {
    mockOverride = phase;
    render(<KeylessSunsetHomeBanner />);
    expect(screen.getByTestId('keyless-sunset-home-banner')).toBeTruthy();
    expect(screen.getByText(title)).toBeTruthy();
    expect(screen.queryByRole('button')).toBeNull();
    expect(screen.queryByTestId('keyless-sunset-home-banner-cta')).toBeNull();

    const gates = renderHook(useKeylessSunset);
    expect(gates.result.current).toMatchObject({
      canCreate: false,
      canRecover,
    });
    mockOverride = 'remote';
    gates.rerender();
    expect(gates.result.current).toMatchObject({
      canCreate: true,
      canRecover: true,
    });
  });

  it.each([
    ['hd-keyless-1', EKeylessSunsetPhase.Active],
    ['hd-1', EKeylessSunsetPhase.RecoveryOnly],
    [undefined, EKeylessSunsetPhase.Retired],
  ] as const)('hides the warning for %s in %s', (walletId, phase) => {
    mockWalletId = walletId;
    mockConfig = { phase };
    const { container } = render(<KeylessSunsetHomeBanner />);
    expect(container.firstChild).toBeNull();
  });
});
