/** @jest-environment jsdom */

import type { ReactNode } from 'react';

import { render, renderHook, screen } from '@testing-library/react';

import { useKeylessSunset } from '@onekeyhq/kit/src/components/KeylessWallet/useKeylessSunset';
import {
  EKeylessSunsetPhase,
  type IKeylessSunsetConfig,
} from '@onekeyhq/shared/types/setting';

import { KeylessSunsetHomeBanner } from './KeylessSunsetHomeBanner';

let mockWalletId: string | undefined;
let mockConfig: IKeylessSunsetConfig | undefined;
let mockOverride: EKeylessSunsetPhase | 'remote';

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
