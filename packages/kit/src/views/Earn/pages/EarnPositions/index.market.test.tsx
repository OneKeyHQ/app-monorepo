/** @jest-environment jsdom */

import EarnPositions from '.';

import { render, screen } from '@testing-library/react';

let mockRouteParams:
  | {
      focusMarket?: string;
      focusProtocols?: string[];
      focusTab?: 'rewards';
      focusAt?: number;
    }
  | undefined;
let mockWide = false;
let mockDesktopDesign = false;
let mockPortfolioPhaseOn = false;

jest.mock('@onekeyhq/components', () => ({
  useMedia: () => ({ gtMd: mockWide }),
}));
jest.mock('../../hooks/useEarnLayout', () => ({
  useIsEarnDesktopDesign: () => mockDesktopDesign,
}));
jest.mock('../../earnPhoneRollout', () => ({
  useEarnPhonePhase: (phase: string) =>
    phase === 'portfolio' && mockPortfolioPhaseOn,
}));
jest.mock('@onekeyhq/kit/src/components/AccountSelector', () => ({
  AccountSelectorProviderMirror: ({
    children,
  }: {
    children: React.ReactNode;
  }) => children,
}));
jest.mock('@onekeyhq/kit/src/hooks/useAppRoute', () => ({
  useAppRoute: () => ({ params: mockRouteParams }),
}));
jest.mock('@onekeyhq/kit-bg/src/states/jotai/atoms', () => ({
  EJotaiContextStoreNames: { earn: 'earn' },
}));
jest.mock('../../EarnProviderMirror', () => ({
  EarnProviderMirror: ({ children }: { children: React.ReactNode }) => children,
}));
jest.mock('../../components/ScopedEarnWindowReturn', () => ({
  ScopedEarnWindowReturn: () => null,
}));
jest.mock('./mobile/MyPortfolioPage', () => ({
  MyPortfolioPage: ({
    focusRequest,
    marketRequest,
    tabRequest,
    tableLayout,
  }: {
    focusRequest?: { protocols: string[]; at: number };
    marketRequest?: { marketKey: string; at: number };
    tabRequest?: { tab: string; at: number };
    tableLayout: boolean;
  }) => (
    <div>
      {marketRequest?.marketKey} {tableLayout ? 'wide' : 'narrow'}
      {tabRequest ? ` ${tabRequest.tab}:${tabRequest.at}` : null}
      {focusRequest
        ? ` focus:${focusRequest.protocols.join(',')}:${focusRequest.at}`
        : null}
    </div>
  ),
}));

beforeEach(() => {
  mockWide = false;
  mockDesktopDesign = false;
  mockPortfolioPhaseOn = false;
  mockRouteParams = undefined;
});

it('opens the requested rewards tab on a narrow layout', () => {
  mockRouteParams = { focusTab: 'rewards', focusAt: 456 };
  render(<EarnPositions />);
  expect(screen.getByText('narrow rewards:456')).toBeTruthy();
});

it('gives a narrow layout the narrow My portfolio', () => {
  const view = render(<EarnPositions />);
  expect(screen.getByText('narrow')).toBeTruthy();

  mockRouteParams = { focusMarket: 'aave:evm--1:market', focusAt: 123 };
  view.rerender(<EarnPositions />);
  expect(screen.getByText('aave:evm--1:market narrow')).toBeTruthy();
});

it('lays My portfolio out wide at desktop width', () => {
  mockWide = true;
  mockDesktopDesign = true;
  render(<EarnPositions />);
  expect(screen.getByText('wide')).toBeTruthy();
});

it('preserves wide table layout on wide native (iPad) while the portfolio phase is off, and uses narrow layout when enabled', () => {
  mockWide = true;
  mockDesktopDesign = false;
  const view = render(<EarnPositions />);
  expect(screen.getByText('wide')).toBeTruthy();

  mockPortfolioPhaseOn = true;
  view.rerender(<EarnPositions />);
  expect(screen.getByText('narrow')).toBeTruthy();
});

it("hands a split's protocols to the phone layout, which opens their cards (P152)", () => {
  mockRouteParams = { focusProtocols: ['aave', 'morpho'], focusAt: 789 };
  render(<EarnPositions />);
  expect(screen.getByText('narrow focus:aave,morpho:789')).toBeTruthy();
});
