import {
  act,
  fireEvent,
  fireEventAsync,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react-native';
import BigNumber from 'bignumber.js';
import { TextInput, View } from 'react-native';

import { Toast } from '@onekeyhq/components';
import { PERPS_L2_BOOK_INTERACTIVE_MAX_AGE_MS } from '@onekeyhq/shared/src/consts/perpCache';
import { ETranslations } from '@onekeyhq/shared/src/locale';

import { showOrderConfirmDialog } from '../modals/OrderConfirmModal';

import { LimitOrderForm } from './LimitOrderForm';

let mockMarket: 'spot' | 'perp';
let mockUnit: 'usd' | 'margin' | 'token';
type IUnitPreference = { sizeInputUnit: typeof mockUnit };
function makeBbo(ask: string, bid = '49000') {
  return {
    coin: 'BTC',
    time: Date.now(),
    localReceivedAt: Date.now(),
    bbo: [{ px: bid }, { px: ask }],
  };
}
let mockBbo: ReturnType<typeof makeBbo> | null;
let mockSzDecimals: number;
let mockSkipConfirm: boolean;
const mockMid = new BigNumber(49_500);
const mockBalances = [
  { coin: 'USDC', total: '1000' },
  { coin: 'BTC', total: '1' },
];
const mockSubmitOrder = jest.fn();

jest.mock('react-native', () => ({
  TextInput: 'TextInput',
  View: 'View',
  StyleSheet: jest.requireActual(
    'react-native-web/dist/cjs/exports/StyleSheet',
  ),
}));
jest.mock('react-intl', () => ({
  useIntl: () => ({ formatMessage: ({ id }: { id: string }) => id }),
}));
jest.mock('@onekeyhq/components', () => ({
  Button: 'View',
  Checkbox: 'View',
  XStack: 'View',
  YStack: 'View',
  DashText: 'Text',
  SizableText: 'Text',
  SegmentSlider: (props: object) => <View {...props} testID="slider" />,
  Select: 'View',
  Toast: { message: jest.fn() },
}));
jest.mock('@onekeyfe/react-native-native-overlay', () => ({}));
jest.mock(
  '@onekeyhq/kit/src/background/instance/backgroundApiProxy',
  () => ({}),
);
jest.mock('@onekeyhq/kit/src/hooks/useAppNavigation', () => () => ({}));
jest.mock('@onekeyhq/kit/src/utils/onboardingEntryGate', () => ({
  shouldRedirectOnboardingToTravelMode: () => false,
}));
jest.mock(
  '@onekeyhq/kit/src/components/AccountSelector/AccountSelectorCreateAddressButton',
  () => ({}),
);
jest.mock('@onekeyhq/kit/src/states/jotai/contexts/accountSelector', () => ({
  useSelectedAccount: () => ({ selectedAccount: {} }),
}));
jest.mock('@onekeyhq/kit/src/states/jotai/contexts/hyperliquid', () => ({
  useActiveTradeInstrumentAtom: () => [
    { coin: 'BTC', mode: mockMarket, assetId: 1 },
  ],
  useBboForOrderPrice: (enabled: boolean) => (enabled ? mockBbo : null),
  useHyperliquidActions: () => ({
    current: { getOrderSigner: jest.fn(), submitOrder: mockSubmitOrder },
  }),
}));
jest.mock('@onekeyhq/kit-bg/src/states/jotai/atoms', () => ({
  usePerpsActiveAccountAtom: () => [{ accountAddress: '0xabc' }],
  usePerpsActiveAccountSummaryAtom: () => [undefined],
  usePerpsActiveAssetAtom: () => [
    { coin: 'BTC', universe: { szDecimals: mockSzDecimals } },
  ],
  usePerpsActiveAssetCtxAtom: () => [{ ctx: { markPrice: '49500' } }],
  usePerpsActiveAssetDataAtom: () => [
    { leverage: { value: 5 }, availableToTrade: ['1000', '1000'] },
  ],
  usePerpsActiveAssetCtxReadyAtom: () => [true],
  usePerpsAccountLoadingInfoAtom: () => [{}],
  usePerpsAccountDisplayReadyAtom: () => [{ statusReady: true }],
  usePerpsActiveAccountStatusAtom: () => [{ canTrade: true }],
  usePerpsActiveAccountEnableTradingModeAtom: () => [{}],
  usePerpsCommonConfigPersistAtom: () => [{}],
  usePerpsCustomSettingsAtom: () => [{ skipOrderConfirm: mockSkipConfirm }],
  usePerpsTradingPreferencesAtom: () => [
    { sizeInputUnit: mockUnit },
    (update: (prev: IUnitPreference) => IUnitPreference) => {
      mockUnit = update({ sizeInputUnit: mockUnit }).sizeInputUnit;
    },
  ],
}));
jest.mock('@onekeyhq/kit-bg/src/states/jotai/atoms/spot', () => ({
  useSpotActiveAssetAtom: () => [
    {
      coin: 'BTC',
      universe: { baseName: 'BTC', quoteName: 'USDC', baseSzDecimals: 5 },
    },
  ],
  useSpotActiveAssetCtxReadyAtom: () => [true],
  useSpotBalancesAtom: () => [{ balances: mockBalances }],
}));
jest.mock('../../../hooks/useTradingPrice', () => ({
  useTradingPrice: () => ({ midPrice: '49500', midPriceBN: mockMid }),
}));
jest.mock('../../../hooks/usePerpsAccountScopedCacheAddress', () => ({
  useIsPerpsAccountSelectionResolved: () => true,
}));
jest.mock('../../../hooks/usePerpsAccountScopedActivePositions', () => ({
  usePerpsAccountScopedActivePositions: () => [],
}));
jest.mock('../../../hooks/usePerpsCrossAvailableAfterMaintenance', () => ({
  usePerpsCrossAvailableAfterMaintenance: jest.fn(),
}));
jest.mock('../../../hooks/usePerpsMarketDataFreshness', () => ({
  usePerpsOrderFormMarketDataFreshness: () => ({ isReady: true }),
}));
jest.mock('../../../utils/perpsMarketDataFreshness', () => ({
  shouldBlockPerpsTradingForMarketData: () => false,
  isPerpsOrderFormDataOfInstrument: async () => true,
}));
jest.mock('../../../hooks/useAggressiveLimitPriceWarning', () => ({
  useGetAggressiveLimitPriceWarning: () => jest.fn(),
}));
jest.mock('../../../hooks/useEnableTradingWithDepositFallback', () => ({
  useConfirmHyperliquidTerms: jest.fn(),
  useRequestEnableTradingWithDepositFallback: jest.fn(),
  useFirstDepositAction: jest.fn(),
}));
jest.mock('../../../hooks/useShowDepositWithdrawModal', () => ({
  usePreloadPerpsUnifoldDepositModals: jest.fn(),
  useShowDepositWithdrawModal: () => ({}),
}));
jest.mock('../../../PerpsAccountSelectorProviderMirror', () => ({}));
jest.mock('../../../PerpsProviderMirror', () => ({}));
jest.mock('../inputs/TradingFormInput', () => ({
  TradingFormInput: ({
    customSuffix,
    ...props
  }: {
    customSuffix?: React.ReactNode;
  }) => (
    <>
      <TextInput accessible {...props} />
      {customSuffix}
    </>
  ),
}));
jest.mock('../modals/EnableTradingStepsDialog', () => ({}));
jest.mock('../modals/OrderConfirmModal', () => ({
  showOrderConfirmDialog: jest.fn(),
}));
jest.mock('../selectors/SizeInputModeSelector', () => ({
  SizeInputModeSelector: (props: object) => <View {...props} testID="unit" />,
}));
jest.mock('../selectors/TimeInForceSelector', () => ({
  TimeInForceSelector: 'View',
}));
jest.mock('./PerpTradingForm', () => ({}));

const ticket = () => (
  <LimitOrderForm
    sourcePage={{ hostKey: 'host', ownerKey: 'page' }}
    symbol="BTC"
    seededPrice="48000"
    onClose={jest.fn()}
  />
);
const toggleBbo = () =>
  fireEvent.press(screen.getByText(ETranslations.Perps_BBO_button_title));
const enterSize = (value: string) =>
  fireEvent(screen.getByPlaceholderText('0.0'), 'change', value);
function switchUnit(unit: typeof mockUnit) {
  fireEvent(screen.getByTestId('unit'), 'change', unit);
  screen.rerender(ticket());
}
function openBbo(value: string) {
  render(ticket());
  toggleBbo();
  enterSize(value);
}
function updateAsk(price: string | undefined) {
  mockBbo = price ? makeBbo(price) : null;
  screen.rerender(ticket());
}
const buy = () => screen.getByTestId('chart-limit-long-button');
const sell = () => screen.getByTestId('chart-limit-short-button');
const confirm = () => jest.mocked(showOrderConfirmDialog).mock.calls[0]?.[0];
function getMinimumAction() {
  const { actions } = jest.mocked(Toast.message).mock.calls[0][0];
  return Array.isArray(actions) ? actions[0] : actions;
}

describe('chart limit order sizing', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    jest.useFakeTimers();
    mockMarket = 'spot';
    mockUnit = 'usd';
    mockBbo = makeBbo('50000');
    mockSzDecimals = 5;
    mockSkipConfirm = false;
  });
  afterEach(() => {
    jest.useRealTimers();
  });

  it('reprices the USD amount on each side after typing has settled', async () => {
    openBbo('500');
    expect(screen.getByText('$500.00')).toBeTruthy();
    act(() => {
      jest.advanceTimersByTime(600);
    });
    updateAsk('50100');

    expect(screen.getByDisplayValue('500')).toBeTruthy();
    expect(screen.getByText('$499.99')).toBeTruthy();
    expect(within(buy()).getByText('≈ $499.99')).toBeTruthy();
    expect(within(sell()).getByText('≈ $499.80')).toBeTruthy();
    await fireEventAsync.press(buy());
    expect(confirm()).toMatchObject({
      price: '50100',
      formData: { side: 'long', size: '0.00998' },
    });
  });

  it('keeps a fixed token size and updates its spot order value', async () => {
    mockUnit = 'token';
    openBbo('0.01');
    updateAsk('50100');
    expect(screen.getByText('$501.00')).toBeTruthy();
    await fireEventAsync.press(buy());
    expect(confirm()).toMatchObject({
      price: '50100',
      formData: { size: '0.01' },
    });
  });

  it('uses the visible BTC size after a unit change from another page', async () => {
    mockSkipConfirm = true;
    openBbo('500');
    mockUnit = 'token';
    screen.rerender(ticket());
    expect(screen.getByDisplayValue('0.01')).toBeTruthy();
    await fireEventAsync.press(sell());
    expect(mockSubmitOrder.mock.calls[0]?.[0]).toMatchObject({
      price: '49000',
      formData: { side: 'short', size: '0.01' },
    });
    expect(within(sell()).getByText('0.01000 BTC')).toBeTruthy();
  });

  it('applies an open minimum toast in the current unit', async () => {
    render(ticket());
    fireEvent(screen.getByDisplayValue('48000'), 'change', '50000');
    enterSize('5');
    await fireEventAsync.press(buy());
    const fill = getMinimumAction();
    switchUnit('token');
    act(() => {
      void fill?.onPress?.();
    });
    expect(screen.getByPlaceholderText('0.0')).toHaveDisplayValue(
      /^0\.00020?$/,
    );
    fireEvent(screen.getByDisplayValue('50000'), 'change', '40000');
    await fireEventAsync.press(buy());
    expect(showOrderConfirmDialog).not.toHaveBeenCalled();
    expect(mockSubmitOrder).not.toHaveBeenCalled();
  });

  it('keeps the advertised minimum when only the quote changes', async () => {
    openBbo('5');
    await fireEventAsync.press(buy());
    const fill = getMinimumAction();
    updateAsk('51000');
    act(() => {
      void fill?.onPress?.();
    });
    expect(screen.getByDisplayValue('10.00')).toBeTruthy();
  });

  it('does not seed a USD order from an expired BBO on unit change', async () => {
    mockUnit = 'token';
    openBbo('0.01');
    act(() => {
      jest.advanceTimersByTime(PERPS_L2_BOOK_INTERACTIVE_MAX_AGE_MS + 1);
    });
    switchUnit('usd');
    updateAsk('50100');
    await fireEventAsync.press(buy());
    expect(showOrderConfirmDialog).not.toHaveBeenCalled();
    expect(screen.getByPlaceholderText('0.0')).toHaveDisplayValue('');
    switchUnit('token');
    expect(screen.getByDisplayValue('0.01')).toBeTruthy();
    await fireEventAsync.press(buy());
    expect(confirm()).toMatchObject({
      price: '50100',
      formData: { size: '0.01' },
    });
  });

  it('recovers a USD amount typed before the first quote', async () => {
    mockBbo = null;
    openBbo('500');
    expect(screen.getByTestId('slider')).toHaveProp('disabled', true);
    await fireEventAsync.press(buy());
    expect(showOrderConfirmDialog).not.toHaveBeenCalled();
    updateAsk('50100');
    expect(screen.getByTestId('slider')).toHaveProp('disabled', false);
    expect(screen.getByText('$499.99')).toBeTruthy();
    await fireEventAsync.press(buy());
    expect(showOrderConfirmDialog).toHaveBeenCalledTimes(1);
  });

  it('retains the visible USD draft across unit switches before enabling BBO', async () => {
    render(ticket());
    fireEvent(screen.getByDisplayValue('48000'), 'change', '');
    enterSize('500');
    switchUnit('token');
    switchUnit('usd');
    expect(screen.getByDisplayValue('500')).toBeTruthy();
    toggleBbo();
    await fireEventAsync.press(buy());
    expect(confirm()).toMatchObject({
      price: '50000',
      formData: { size: '0.01' },
    });
  });

  it.each(['usd', 'margin'] as const)(
    'does not revive an earlier %s conversion after a token edit and quote gap',
    async (unit) => {
      mockMarket = 'perp';
      mockUnit = 'token';
      openBbo('0.012');
      switchUnit(unit);
      switchUnit('token');
      enterSize('0.01');
      updateAsk(undefined);
      switchUnit(unit);
      updateAsk('50100');
      expect(screen.getByPlaceholderText('0.0')).toHaveDisplayValue('');
      await fireEventAsync.press(buy());
      expect(showOrderConfirmDialog).not.toHaveBeenCalled();
      switchUnit('token');
      expect(screen.getByDisplayValue('0.01')).toBeTruthy();
      await fireEventAsync.press(buy());
      expect(confirm()).toMatchObject({
        price: '50100',
        formData: { size: '0.01' },
      });
    },
  );

  it('does not submit a hidden token amount when BBO is turned off', async () => {
    mockMarket = 'perp';
    mockUnit = 'token';
    mockSkipConfirm = true;
    openBbo('0.01');
    updateAsk(undefined);
    switchUnit('usd');
    updateAsk('50100');
    toggleBbo();
    expect(screen.getByPlaceholderText('0.0')).toHaveDisplayValue('');
    await fireEventAsync.press(buy());
    expect(mockSubmitOrder).not.toHaveBeenCalled();
    expect(showOrderConfirmDialog).not.toHaveBeenCalled();
    enterSize('480');
    await fireEventAsync.press(buy());
    expect(mockSubmitOrder.mock.calls[0]?.[0]).toMatchObject({
      price: '48000',
      formData: { size: '0.01', bboPriceMode: null },
    });
  });

  it('restores the typed USD after an unavailable margin conversion', async () => {
    mockMarket = 'perp';
    openBbo('500');
    updateAsk(undefined);
    switchUnit('margin');
    updateAsk('50100');
    switchUnit('usd');
    expect(screen.getByDisplayValue('500')).toBeTruthy();
    await fireEventAsync.press(buy());
    expect(confirm()).toMatchObject({
      price: '50100',
      formData: { size: '0.00998' },
    });
  });

  it('does not reuse a previous lot when the limit price changes', async () => {
    mockMarket = 'perp';
    mockSzDecimals = 2;
    mockBbo = makeBbo('2500', '2499');
    render(ticket());
    fireEvent(screen.getByDisplayValue('48000'), 'change', '2600');
    toggleBbo();
    enterSize('25');
    expect(within(buy()).getByText('≈ $25.00')).toBeTruthy();
    toggleBbo();
    await fireEventAsync.press(buy());
    expect(showOrderConfirmDialog).not.toHaveBeenCalled();
    expect(screen.getByDisplayValue('25')).toBeTruthy();
    switchUnit('token');
    expect(screen.getByPlaceholderText('0.0')).toHaveDisplayValue('');
    switchUnit('usd');
    expect(screen.getByDisplayValue('25')).toBeTruthy();
    fireEvent(screen.getByDisplayValue('2600'), 'change', '2500');
    await fireEventAsync.press(buy());
    expect(confirm()).toMatchObject({
      price: '2500',
      formData: { size: '0.01' },
    });
  });

  it.each([
    ['usd', '500'],
    ['margin', '100'],
  ] as const)(
    'sizes a quick perp sell from the bid for %s input',
    async (unit, amount) => {
      mockMarket = 'perp';
      mockUnit = unit;
      openBbo(amount);
      await fireEventAsync.press(sell());
      expect(confirm()).toMatchObject({
        price: '49000',
        formData: { side: 'short', size: '0.0102' },
      });
      expect(mockSubmitOrder).not.toHaveBeenCalled();
    },
  );

  it('uses the quote after async checks and freezes the confirmation', async () => {
    openBbo('500');
    fireEvent.press(buy());
    updateAsk('50100');
    await waitFor(() => expect(showOrderConfirmDialog).toHaveBeenCalled());
    updateAsk('52000');
    expect(confirm()).toMatchObject({
      price: '50100',
      formData: { size: '0.00998' },
    });
  });

  it('keeps percentage sizing separate and restores the typed limit price', async () => {
    openBbo('400');
    fireEvent(screen.getByTestId('slider'), 'change', 50);
    updateAsk('50100');
    expect(screen.getByDisplayValue('50%')).toBeTruthy();
    expect(screen.getByText('$499.99')).toBeTruthy();
    toggleBbo();
    fireEvent(screen.getByPlaceholderText('0.0'), 'focus');
    expect(screen.getByDisplayValue('')).toBeTruthy();
    enterSize('480');
    await fireEventAsync.press(buy());
    expect(confirm()).toMatchObject({
      price: '48000',
      formData: { size: '0.01', bboPriceMode: null },
    });
  });
});
