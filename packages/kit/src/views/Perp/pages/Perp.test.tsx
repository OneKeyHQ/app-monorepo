/** @jest-environment jsdom */
// A visit to Perps starts when its tab comes to the front, or when a pair opens
// over another tab, with the Perps tab mounted behind it.

import type { PropsWithChildren } from 'react';
import { useEffect, useSyncExternalStore } from 'react';

import { act, render } from '@testing-library/react';

import {
  EPerpPageEnterSource,
  setPerpPageEnterSource,
} from '@onekeyhq/shared/src/logger/scopes/perp/perpPageSource';

const state = {
  isFocused: false,
  isPairOverOtherTab: false,
  perpDisabled: false,
  hydrated: true,
  simple: true,
};
const listeners = new Set<() => void>();
function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}
const useValue = (name: keyof typeof state) =>
  useSyncExternalStore(subscribe, () => state[name]);
const update = (next: Partial<typeof state>) =>
  act(() => {
    Object.assign(state, next);
    listeners.forEach((listener) => listener());
  });

const perpPageView = jest.fn();
const perpAccountStatus = jest.fn();
const refreshConfig = jest.fn();
const switchTab = jest.fn();

const Empty = () => null;
const Mirror = ({ children }: PropsWithChildren) => children;
const mocks: Record<string, object> = {
  '@react-navigation/native': {
    useIsFocused: () => useValue('isFocused'),
    useFocusEffect: (effect: () => void) => {
      const isFocused = useValue('isFocused');
      useEffect(() => (isFocused ? effect() : undefined), [effect, isFocused]);
    },
  },
  'react-intl': { useIntl: () => ({ formatMessage: () => '' }) },
  'react-native-safe-area-context': {},
  '@onekeyhq/components': {
    HeaderIconButton: Empty,
    Page: Object.assign(() => null, { Body: Empty }),
    SizableText: Empty,
    Stack: Empty,
    XStack: Empty,
    YStack: Empty,
    useMedia: () => ({ gtMd: false }),
    useSafeAreaInsets: () => ({ top: 0 }),
  },
  '@onekeyhq/kit/src/hooks/useThemeVariant': { useThemeVariant: () => 'light' },
  '@onekeyhq/kit/src/states/jotai/contexts/hyperliquid': {
    usePerpsActivePositionAtom: () => [{}],
  },
  '@onekeyhq/kit/src/views/Perp/hooks/usePerpsTradingUiMode': {
    usePerpsTradingUiMode: () => 'simple',
    usePerpsSavedTradingUiMode: () => {
      const hydrated = useValue('hydrated');
      const simple = useValue('simple');
      if (!hydrated) return undefined;
      return simple ? 'simple' : 'pro';
    },
  },
  '@onekeyhq/kit-bg/src/states/jotai/atoms': {
    usePerpsCustomSettingsAtom: () => [
      {
        mobileTradingModeOrigin: 'freshDefault',
        mobileTradingModeSource: useValue('simple')
          ? undefined
          : 'modeSelector',
      },
    ],
    useAccountIsAutoCreatingAtom: () => [undefined],
    useIndexedAccountAddressCreationStateAtom: () => [undefined],
    usePerpsAbstractionModeAtom: () => [undefined],
    usePerpsAccountLoadingInfoAtom: () => [{}],
    usePerpsActiveAccountAtom: () => [{ accountId: 'a', walletType: 'hd' }],
    usePerpsActiveAccountStatusAtom: () => [{}],
    usePerpsComputedAccountValueAtom: () => [undefined],
  },
  '@onekeyhq/shared/src/logger/logger': {
    defaultLogger: { perp: { common: { perpPageView, perpAccountStatus } } },
  },
  '@onekeyhq/shared/src/platformEnv': {
    __esModule: true,
    default: { isNative: true },
  },
  '../../../background/instance/backgroundApiProxy': {
    __esModule: true,
    default: {
      serviceHyperliquid: { updatePerpsConfigByServerSilently: refreshConfig },
    },
  },
  '../../../hooks/useAppNavigation': {
    __esModule: true,
    default: () => ({ switchTab }),
  },
  '../../../hooks/usePerpTabConfig': {
    usePerpTabConfig: () => ({ perpDisabled: useValue('perpDisabled') }),
  },
  '../PerpsAccountSelectorProviderMirror': {
    PerpsAccountSelectorProviderMirror: Mirror,
  },
  '../PerpsProviderMirror': { PerpsProviderMirror: Mirror },
  '../PerpTabLayout/perpTabLayoutState': {
    useIsPerpPairOverOtherTab: () => useValue('isPairOverOtherTab'),
  },
  '../components/PerpsGlobalEffects': { PerpsGlobalEffects: Empty },
  '../hooks/usePerpsRecallEntry': { resetPerpsRecallImpressions: Empty },
  '../utils/perpAccountStatusAnalytics': {
    buildPerpAccountStatusAnalyticsParams: ({
      source,
    }: {
      source: string;
    }) => ({
      source,
    }),
  },
  '../utils/preloadPerpsDepositSelectTokenModal': {
    preloadPerpsDepositSelectTokenModal: Empty,
  },
  '../utils/preloadPerpsDepositWithdrawModal': {
    preloadPerpsDepositWithdrawModal: Empty,
  },
  '../utils/preloadPerpsMobileMarketPage': {
    preloadPerpsMobileMarketPage: Empty,
  },
  '../utils/preloadPerpsTokenSelector': {
    preloadPerpsMobileTokenSelectorPage: Empty,
  },
  // What the page draws does not matter here.
  '@onekeyhq/kit-bg/src/states/jotai/atoms/devSettings': {},
  '@onekeyhq/shared/src/utils/openUrlUtils': {},
  '../../../components/LazyPageContainer': {},
  '../../../components/TabPageHeader': {},
  '../components/PerpContentFooter': {},
  '../components/PerpsActivityCenterAction': {},
  '../components/PerpSettingsButton': {},
  '../components/Simple/PerpsMobileMode': {},
  '../components/TradingPanel/components/PerpsHeaderRight': {},
  '../layouts/PerpDesktopLayout': {},
  '../layouts/PerpMobilePagerLayout': {},
  '../router/simplePerpPages': {},
  '../utils/mobileLayoutTrace': {},
  './ExtPerp': {},
};
Object.entries(mocks).forEach(([path, mock]) => jest.doMock(path, () => mock));
const { default: Perp } = jest.requireActual<typeof import('./Perp')>('./Perp');

const modeInfo = {
  tradingUiMode: 'simple',
  tradingUiModeOrigin: 'freshDefault',
  tradingUiModeSource: 'freshDefault',
};
const AWAY = { isFocused: false, isPairOverOtherTab: false };

beforeEach(() => {
  jest.clearAllMocks();
  Object.assign(state, AWAY, {
    perpDisabled: false,
    hydrated: true,
    simple: true,
  });
});

it.each([
  ['its tab in front', { isFocused: true }],
  ['a pair over another tab', { isPairOverOtherTab: true }],
])('logs a visit once with its source for %s', (_name, inUse) => {
  render(<Perp />);
  expect(perpPageView).not.toHaveBeenCalled();
  expect(refreshConfig).not.toHaveBeenCalled();

  const first = { ...modeInfo, source: EPerpPageEnterSource.UniversalSearch };
  setPerpPageEnterSource(first.source);
  update(inUse);
  const { calls: pageViews } = perpPageView.mock;
  expect(pageViews).toEqual([[{ ...first, walletType: 'hd' }]]);
  expect(perpAccountStatus.mock.calls).toEqual([[first]]);
  // Whether the region allows Perps is asked again with every visit.
  expect(refreshConfig).toHaveBeenCalledTimes(1);

  update(AWAY);
  expect(perpPageView).toHaveBeenCalledTimes(1);
  // The account is known by now, so its status is sent at once.
  const second = { ...modeInfo, source: EPerpPageEnterSource.MarketBanner };
  setPerpPageEnterSource(second.source);
  update(inUse);
  expect(pageViews.slice(1)).toEqual([[{ ...second, walletType: 'hd' }]]);
  expect(perpAccountStatus.mock.calls).toEqual([[first], [second]]);
  expect(refreshConfig).toHaveBeenCalledTimes(2);
});

it('sends the user to the wallet from its own tab only when Perps is disabled', () => {
  render(<Perp />);
  update({ isPairOverOtherTab: true, perpDisabled: true });
  update(AWAY);
  expect(switchTab).not.toHaveBeenCalled();
  update({ isFocused: true });
  expect(switchTab).toHaveBeenCalledTimes(1);
});

it('waits for saved settings and does not count a mode switch as another visit', () => {
  update({ hydrated: false, isFocused: true });
  render(<Perp />);
  expect(perpPageView).not.toHaveBeenCalled();
  expect(perpAccountStatus).not.toHaveBeenCalled();
  update({ hydrated: true });
  expect(perpPageView).toHaveBeenCalledWith(expect.objectContaining(modeInfo));
  update({ simple: false });
  expect(perpPageView).toHaveBeenCalledTimes(1);
  expect(perpAccountStatus).toHaveBeenCalledTimes(1);
  update(AWAY);
  update({ isFocused: true });
  expect(perpPageView).toHaveBeenLastCalledWith(
    expect.objectContaining({
      tradingUiMode: 'pro',
      tradingUiModeOrigin: 'freshDefault',
      tradingUiModeSource: 'modeSelector',
    }),
  );
});
