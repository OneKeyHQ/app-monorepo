/** @jest-environment jsdom */

import type { PropsWithChildren } from 'react';

import { fireEvent, render, screen } from '@testing-library/react';

import { EModalPerpRoutes } from '@onekeyhq/shared/src/routes/perp';

import { PerpTestIDs } from '../../testIDs';

import { PerpTickerBarMobile } from './PerpTickerBarMobile';

const mockPush = jest.fn();
let mockPane: 'primary' | undefined;
let mockIsSplitMainActive = false;

jest.mock('react-intl', () => ({
  useIntl: () => ({ formatMessage: ({ id }: { id: string }) => id }),
}));
jest.mock('@onekeyhq/components', () => {
  const Box = ({ children }: PropsWithChildren) => <div>{children}</div>;
  return {
    Badge: Box,
    DebugRenderTracker: Box,
    IconButton: ({
      testID,
      onPress,
    }: {
      testID: string;
      onPress: () => void;
    }) => (
      <button type="button" data-testid={testID} onClick={onPress}>
        {testID}
      </button>
    ),
    SizableText: Box,
    Stack: Box,
    XStack: Box,
    YStack: Box,
    useInPagePane: () => mockPane,
    useIsSplitMainActive: () => mockIsSplitMainActive,
  };
});
jest.mock('@onekeyhq/kit/src/background/instance/backgroundApiProxy', () => ({
  __esModule: true,
  default: {
    simpleDb: { perp: { getPerpData: () => new Promise(() => {}) } },
  },
}));
jest.mock('@onekeyhq/kit/src/hooks/useAppNavigation', () => ({
  __esModule: true,
  default: () => ({ push: mockPush }),
}));
jest.mock('@onekeyhq/kit/src/states/jotai/contexts/hyperliquid/atoms', () => ({
  useActiveTradeInstrumentAtom: () => [{ mode: 'perp', coin: 'ETH' }],
  usePerpsMaxBuilderFeeAtom: () => [undefined, () => {}],
  usePerpsTokenSearchAliasesAtom: () => [{}, () => {}],
}));
jest.mock('@onekeyhq/kit/src/utils/onboardingEntryGate', () => ({
  shouldRedirectOnboardingToTravelMode: () => false,
}));
jest.mock('@onekeyhq/kit/src/views/Market/components/PerpsBadges', () => ({
  PerpDexBadge: () => null,
}));
jest.mock('@onekeyhq/shared/src/utils/perpsUtils', () => ({
  getTokenSubtitle: () => undefined,
}));
jest.mock('../../hooks/useActiveTradeDisplay', () => ({
  useActiveTradeDisplay: () => ({ coin: 'ETH' }),
}));
jest.mock('../../utils/mobileLayoutTrace', () => ({
  tracePerpsMobileLayout: () => {},
}));
jest.mock('../../utils/styleUtils', () => ({
  getTradingButtonStyleValues: () => ({}),
}));
jest.mock('../PerpSettingsButton', () => ({ PerpSettingsButton: () => null }));
jest.mock('../PerpsRecallDialog', () => ({ PerpsRecallAction: () => null }));
jest.mock('../TokenSelector/PerpTokenSelector', () => ({
  PerpTokenSelectorMobile: () => null,
}));

describe('the chart button of the trade form', () => {
  it.each([
    ['opens the chart page from a form alone', undefined, false, 1],
    ['opens it from the form beside the iPad chart too', 'primary', true, 1],
    ['does nothing beside the chart of the split view', undefined, true, 0],
  ] as const)('%s', (_, pane, isSplitMainActive, times) => {
    mockPane = pane;
    mockIsSplitMainActive = isSplitMainActive;
    mockPush.mockClear();
    render(<PerpTickerBarMobile />);
    fireEvent.click(screen.getByTestId(PerpTestIDs.CandleChartButton));
    expect(mockPush.mock.calls).toEqual(
      Array.from({ length: times }, () => [EModalPerpRoutes.MobilePerpMarket]),
    );
  });
});
