import { render } from '@testing-library/react-native';

import { PerpTradingPanel } from './PerpTradingPanel';
import { TradingButtonGroup } from './TradingButtonGroup';

let mockSelectedId: string | null;
let mockBoundId: string | null;
let mockCached: boolean;

jest.mock('react-native', () => ({
  StyleSheet: jest.requireActual(
    'react-native-web/dist/cjs/exports/StyleSheet',
  ),
}));
jest.mock('@onekeyhq/components', () => ({
  DebugRenderTracker: 'View',
  XStack: 'View',
  YStack: 'View',
  Icon: 'View',
  SizableText: 'Text',
  Button: 'View',
}));
jest.mock('react-intl', () => ({
  useIntl: () => ({ formatMessage: ({ id }: { id: string }) => id }),
}));
jest.mock('@onekeyhq/kit/src/hooks/useAppNavigation', () => () => ({}));
jest.mock('@onekeyhq/kit/src/utils/onboardingEntryGate', () => ({
  shouldRedirectOnboardingToTravelMode: () => false,
}));
jest.mock(
  '@onekeyhq/kit/src/components/AccountSelector/AccountSelectorCreateAddressButton',
  () => ({
    AccountSelectorCreateAddressButton: ({
      buttonRender,
    }: {
      buttonRender: () => React.ReactNode;
    }) => buttonRender(),
  }),
);
jest.mock('@onekeyhq/kit/src/states/jotai/contexts/accountSelector', () => ({
  useActiveAccount: () => ({
    activeAccount: {
      ready: true,
      indexedAccount: mockSelectedId ? { id: mockSelectedId } : undefined,
    },
  }),
  useSelectedAccount: () => ({
    selectedAccount: { indexedAccountId: mockSelectedId },
  }),
}));
jest.mock('@onekeyhq/kit/src/states/jotai/contexts/accountSelector/atoms', () =>
  jest.requireMock<
    typeof import('@onekeyhq/kit/src/states/jotai/contexts/accountSelector')
  >('@onekeyhq/kit/src/states/jotai/contexts/accountSelector'),
);
jest.mock('@onekeyhq/kit/src/states/jotai/contexts/hyperliquid', () => ({
  useActiveTradeInstrumentAtom: () => [{ mode: 'perp' }],
  useTradingLoadingAtom: () => [false],
}));
jest.mock('@onekeyhq/kit-bg/src/states/jotai/atoms', () => ({
  getPerpsAccountDisplaySnapshotEntry: () =>
    mockCached ? { account: { accountAddress: '0xbbb' } } : undefined,
  usePerpsAccountDisplayReadyAtom: () => [{ statusReady: !mockCached }],
  usePerpsAccountDisplaySnapshotAtom: () => [{}],
  usePerpsAccountLoadingInfoAtom: () => [{ selectAccountLoading: false }],
  usePerpsActiveAccountAtom: () => [
    {
      indexedAccountId: mockBoundId,
      accountAddress:
        mockBoundId === 'A' || mockBoundId === 'watch' ? '0xaaa' : null,
      unavailableForAccountId:
        mockSelectedId === 'unsupported' ? mockSelectedId : undefined,
    },
  ],
  usePerpsActiveAccountStatusAtom: () => [
    {
      canTrade: mockBoundId === 'A' && !mockCached,
      details: mockBoundId && !mockCached ? {} : undefined,
      accountAddress:
        mockBoundId === 'A' || mockBoundId === 'watch' ? '0xaaa' : null,
      canCreateAddress: mockBoundId === 'empty',
      accountNotSupport: !mockBoundId || mockBoundId === 'watch',
    },
  ],
  usePerpsActiveAccountEnableTradingModeAtom: () => [{}],
  useHyperLiquidAgentPasswordStatusAtom: () => [{}],
}));
jest.mock('./panels/PerpTradingForm', () => ({ PerpTradingForm: () => null }));
jest.mock('./TradingButtonGroup', () => ({
  TradingButtonGroup: jest.fn(() => null),
}));

it.each([false, true])(
  'does not expose a submit handler for the previous wallet (cached = %s)',
  (cached) => {
    jest.clearAllMocks();
    mockSelectedId = 'B';
    mockBoundId = 'A';
    mockCached = cached;
    const view = render(<PerpTradingPanel />);
    const button = view.getByTestId('perp-order-confirm-btn');
    expect(TradingButtonGroup).not.toHaveBeenCalled();
    expect(button.props.disabled).toBe(true);
    expect(button.props.onPress).toBeUndefined();

    mockSelectedId = 'A';
    mockCached = false;
    view.rerender(<PerpTradingPanel isMobile />);
    expect(view.queryByTestId('perp-order-confirm-btn')).toBeNull();
    expect(TradingButtonGroup).toHaveBeenCalled();
  },
);

it('keeps the cached layout until the first lookup completes', () => {
  jest.clearAllMocks();
  mockSelectedId = 'B';
  mockBoundId = null;
  mockCached = true;
  render(<PerpTradingPanel />);
  expect(TradingButtonGroup).toHaveBeenCalled();
});

it.each<[string | null, string | null, string]>([
  ['empty', 'empty', 'perp-create-address-btn'],
  ['watch', 'watch', 'perp-connect-wallet-button'],
  ['unsupported', null, 'perp-connect-wallet-button'],
  [null, null, 'perp-connect-wallet-button'],
])('keeps account setup accessible for %s', (selected, bound, button) => {
  mockCached = selected === 'empty' || selected === 'unsupported';
  mockSelectedId = selected;
  mockBoundId = bound;
  const view = render(<PerpTradingPanel />);
  expect(view.getByTestId(button)).toBeTruthy();
});
