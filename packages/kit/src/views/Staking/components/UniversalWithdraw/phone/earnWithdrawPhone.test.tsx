/** @jest-environment jsdom */

import { useContext } from 'react';
import type { ReactNode } from 'react';

import { render, renderHook, screen } from '@testing-library/react';

import { EarnPhoneContentWidthContext } from '@onekeyhq/kit/src/views/Earn/pages/EarnRouter/phone/earnSheetPageContext';

import { EarnWithdrawPhoneLayout } from './EarnWithdrawPhoneLayout';
import { useIsEarnPhoneWithdraw } from './useIsEarnPhoneWithdraw';
import { getWithdrawDoneHeaderControls } from './withdrawDoneHeaderControls';

import type { IHeaderRightViewProps } from '../../../pages/ManagePosition/components/HeaderRight';

let mockIsEarnDesktopDesign = false;
let mockSheetsPhase = false;

jest.mock('@onekeyhq/kit/src/views/Earn/hooks/useEarnLayout', () => ({
  useIsEarnDesktopDesign: () => mockIsEarnDesktopDesign,
}));
jest.mock('@onekeyhq/kit/src/views/Earn/earnPhoneRollout', () => ({
  useEarnPhonePhase: (phase: string) => phase === 'sheets' && mockSheetsPhase,
}));
jest.mock('@onekeyhq/components', () => ({
  YStack: ({
    children,
    maxWidth,
  }: {
    children?: ReactNode;
    maxWidth?: number;
  }) => (
    <div data-testid="phone-column" data-max-width={maxWidth}>
      {children}
    </div>
  ),
  useIsKeyboardShown: () => false,
}));

afterEach(() => {
  mockIsEarnDesktopDesign = false;
  mockSheetsPhase = false;
});

describe('useIsEarnPhoneWithdraw', () => {
  // With the phase off, native keeps the flow of the release before it
  it('keeps the phone on its old withdraw flow until the sheets phase is on', () => {
    const { result } = renderHook(() => useIsEarnPhoneWithdraw());
    expect(result.current).toBe(false);
  });

  it("gives the phone design's layout the withdraw sheet once the phase is on", () => {
    mockSheetsPhase = true;
    const { result } = renderHook(() => useIsEarnPhoneWithdraw());
    expect(result.current).toBe(true);
  });

  it('leaves the desktop design its own withdraw window', () => {
    mockSheetsPhase = true;
    mockIsEarnDesktopDesign = true;
    const { result } = renderHook(() => useIsEarnPhoneWithdraw());
    expect(result.current).toBe(false);
  });
});

// 12-06 Q6: a wide native screen keeps the phone's width, the footer with it
it("holds the withdraw sheet in the phone's column", () => {
  function FooterWidth() {
    return <span>{useContext(EarnPhoneContentWidthContext)}</span>;
  }
  render(
    <EarnWithdrawPhoneLayout>
      <FooterWidth />
    </EarnWithdrawPhoneLayout>,
  );
  expect(
    screen.getByTestId('phone-column').getAttribute('data-max-width'),
  ).toBe('640');
  expect(screen.getByText('640')).toBeTruthy();
});

describe('getWithdrawDoneHeaderControls', () => {
  const onHistory = jest.fn();
  const formControls: IHeaderRightViewProps = {
    pendingCount: 2,
    historyText: 'History',
    showHistory: true,
    showPendleControls: true,
    hasRefreshQuote: true,
    showQuoteRefresh: true,
    onHistory,
    onOpenSlippage: jest.fn(),
    onRefreshQuote: jest.fn(),
  };

  // P268, P269: the done view's header is History alone
  it("keeps the form's History alone", () => {
    const controls = getWithdrawDoneHeaderControls(formControls);
    expect(controls).toEqual(
      expect.objectContaining({
        historyText: 'History',
        showHistory: true,
        pendingCount: 0,
        showPendleControls: false,
        showQuoteRefresh: false,
      }),
    );
    controls?.onHistory();
    expect(onHistory).toHaveBeenCalledTimes(1);
  });

  it.each<[string, IHeaderRightViewProps | null]>([
    ['no controls', null],
    ['a form without History', { ...formControls, showHistory: false }],
    ['a loading form', { ...formControls, historyInactive: true }],
  ])('gives none for %s', (_case, controls) => {
    expect(getWithdrawDoneHeaderControls(controls)).toBeNull();
  });
});
