import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';

import { useOverlayPageScope } from '@onekeyfe/react-native-native-overlay';
import { useHeaderHeight } from '@react-navigation/elements';
import {
  useIsFocused,
  useNavigation,
  useRoute,
} from '@react-navigation/native';
import BigNumber from 'bignumber.js';
import { useIntl } from 'react-intl';
import Animated, {
  cancelAnimation,
  useAnimatedStyle,
  useSharedValue,
  withSequence,
  withTiming,
} from 'react-native-reanimated';

import {
  Button,
  ButtonPressHapticProvider,
  Dialog,
  Haptics,
  Icon,
  ImpactFeedbackStyle,
  Page,
  ScrollView,
  SizableText,
  Spinner,
  Switch,
  Toast,
  XStack,
  YStack,
  useIsModalPage,
  useTabSceneWindow,
  useTheme,
} from '@onekeyhq/components';
import { HeaderIconButton } from '@onekeyhq/components/src/layouts/Navigation/Header';
import type { StackNavigationProp } from '@onekeyhq/components/src/layouts/Navigation/StackNavigator';
import {
  AutoSizeAmountInput,
  type IAutoSizeAmountInputRef,
} from '@onekeyhq/kit/src/components/AmountInput/AutoSizeAmountInput';
import { AmountKeypadKeys } from '@onekeyhq/kit/src/components/AmountKeypad';
import useAppNavigation from '@onekeyhq/kit/src/hooks/useAppNavigation';
import { useThemeVariant } from '@onekeyhq/kit/src/hooks/useThemeVariant';
import {
  type ITradingFormData,
  useActiveTradeInstrumentAtom,
  useTradingLoadingAtom,
} from '@onekeyhq/kit/src/states/jotai/contexts/hyperliquid';
import { usePerpsSimpleDraftAtom } from '@onekeyhq/kit/src/states/jotai/contexts/hyperliquid/atoms';
import {
  getPerpsTradingUiMode,
  isPerpsSimpleModeAvailable,
} from '@onekeyhq/kit/src/states/jotai/contexts/hyperliquid/utils/perpsTradingUiMode';
import {
  perpsCustomSettingsAtom,
  usePerpsActiveAccountAtom,
  usePerpsActiveAccountSummaryAtom,
  usePerpsActiveAssetAtom,
  usePerpsActiveAssetCtxAtom,
  usePerpsCommonConfigPersistAtom,
  usePerpsCustomSettingsAtom,
  usePerpsTradingPreferencesAtom,
} from '@onekeyhq/kit-bg/src/states/jotai/atoms';
import { dismissKeyboardWithDelay } from '@onekeyhq/shared/src/keyboard';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import { defaultLogger } from '@onekeyhq/shared/src/logger/logger';
import platformEnv from '@onekeyhq/shared/src/platformEnv';
import {
  EModalPerpRoutes,
  type IModalPerpParamList,
} from '@onekeyhq/shared/src/routes/perp';
import {
  computeMaxTradeSize,
  parseDexCoin,
  resolveTradingSizeBN,
} from '@onekeyhq/shared/src/utils/perpsUtils';
import { EPerpsSizeInputMode } from '@onekeyhq/shared/types/hyperliquid/types';

import { PerpActionButton } from '../components/PerpActionButton';
import { DottedSlider } from '../components/Simple/DottedSlider/DottedSlider';
import { resolveDottedSliderColor } from '../components/Simple/DottedSlider/dottedSliderUtils';
import { useSimpleScope } from '../components/Simple/PerpsMobileMode';
import { showSimpleLeverageDialog } from '../components/Simple/SimpleLeverageDialog';
import { SimpleMarketHeader } from '../components/Simple/SimpleMarketHeader';
import { showSimpleOrderTypeDialog } from '../components/Simple/SimpleOrderTypeDialog';
import { simplePerpsCardStyle } from '../components/Simple/simpleStyles';
import { SimpleValue } from '../components/Simple/SimpleValue';
import { TradingGuardWrapper } from '../components/TradingGuardWrapper';
import { getPerpsMinimumOrderSuggestion } from '../components/TradingPanel/inputs/sizeInputConversion';
import {
  showOrderConfirmDialog,
  useSubmitReviewedPerpsOrder,
} from '../components/TradingPanel/modals/OrderConfirmModal';
import { useGetAggressiveLimitPriceWarning } from '../hooks/useAggressiveLimitPriceWarning';
import {
  LEVERAGE_RECONCILE_INTERVAL_MS,
  getSimpleLeverageRequests,
  hasTradeCapacity,
  reconcileSimpleLeverage,
  replaceSimplePendingLeverage,
  sameLeverage,
  useLiquidationPrice,
  usePerpsOrderAssetData,
} from '../hooks/useLiquidationPrice';
import { useIsPerpsAccountSelectionResolved } from '../hooks/usePerpsAccountScopedCacheAddress';
import { usePerpsAmountKeypad } from '../hooks/usePerpsAmountKeypad';
import { getCurrentPerpsMarketDataFreshness } from '../hooks/usePerpsMarketDataFreshness';
import { useShowDepositWithdrawModal } from '../hooks/useShowDepositWithdrawModal';
import { useSimpleMarketFocus } from '../hooks/useSimpleMarketFocus';
import { useTradingPrice } from '../hooks/useTradingPrice';
import { PerpsAccountSelectorProviderMirror } from '../PerpsAccountSelectorProviderMirror';
import { PerpsProviderMirror } from '../PerpsProviderMirror';
import { exitPerpPairModal } from '../PerpTabLayout/perpTabLayoutState';
import { shouldShowOrderConfirm } from '../utils/aggressiveLimitPrice';
import { simplePrice, simpleUsd } from '../utils/simpleDisplay';
import {
  getSimpleOrderPreview,
  validateSimpleAmountInput,
} from '../utils/simpleTrading';

import type { ISimpleOrderType } from '../components/Simple/SimpleOrderTypeDialog';
import type { ISimpleOrderError } from '../utils/simpleTrading';
import type { RouteProp } from '@react-navigation/native';
import type { LayoutChangeEvent } from 'react-native';

type IDirectOrderRequest = {
  phase: 'quote' | 'cancelled' | 'dispatching';
};

const ORDER_ACTION_HEIGHT = 48;
// Standard form (292), slider (60), keypad (4 x 64 + 8) and Android inset (12).
const ANDROID_FULL_ORDER_HEIGHT = 292 + 60 + 4 * 64 + 8 + 12;
const ANDROID_COMPACT_ORDER_HEIGHT = 232 + 52 + 4 * 48 + 4 + 12;
// Two 152dp columns, a 16dp gap and 20dp padding on each side.
const ANDROID_TWO_COLUMN_WIDTH = 360;

const ORDER_VALIDATION: Record<ISimpleOrderError, ETranslations> = {
  invalidAmount: ETranslations.defi_action_invalid_amount__msg,
  minimumOrderValue: ETranslations.perp_simple_minimum_order_value__msg,
  insufficientMargin: ETranslations.perp_insufficient_margin__title,
};

function SimpleOrderUnitSetting({
  value: initialValue,
  onChange,
}: {
  value: 'token' | 'usd' | 'margin';
  onChange: (value: 'token' | 'usd' | 'margin') => void;
}) {
  const intl = useIntl();
  const [value, setValue] = useState(initialValue);
  const labels = {
    token: intl.formatMessage({ id: ETranslations.content__amount }),
    usd: `${intl.formatMessage({ id: ETranslations.global_value })} ($)`,
    margin: `${intl.formatMessage({ id: ETranslations.perp_cost })} ($)`,
  };
  return (
    <YStack gap="$3">
      <SizableText size="$bodyMdMedium" color="$textSubdued">
        {intl.formatMessage({ id: ETranslations.perp_size_input_title })}
      </SizableText>
      {([['token', 'usd'], ['margin']] as const).map((row) => (
        <XStack key={row[0]} gap="$3">
          {row.map((unit) => (
            <YStack key={unit} flex={1} minWidth={0}>
              <YStack
                testID={`perps-simple-unit-${unit}`}
                width="100%"
                minHeight={48}
                px="$2"
                py="$2"
                alignItems="center"
                justifyContent="center"
                borderRadius="$3"
                borderWidth={1}
                borderColor={
                  value === unit ? '$borderActive' : '$borderSubdued'
                }
                bg="$bg"
                accessibilityRole="radio"
                accessibilityState={{ checked: value === unit }}
                onPress={() => {
                  if (unit === value) return;
                  setValue(unit);
                  onChange(unit);
                }}
              >
                <SizableText
                  size="$bodyMdMedium"
                  fontWeight="600"
                  textAlign="center"
                >
                  {labels[unit]}
                </SizableText>
              </YStack>
            </YStack>
          ))}
          {row.length === 1 ? <YStack flex={1} /> : null}
        </XStack>
      ))}
    </YStack>
  );
}

function SimpleOrderConfirmationSetting() {
  const intl = useIntl();
  const [settings, setSettings] = usePerpsCustomSettingsAtom();
  return (
    <XStack alignItems="center" gap="$3" justifyContent="space-between">
      <SizableText
        size="$bodyMdMedium"
        color="$text"
        flexShrink={1}
        y={platformEnv.isNativeIOS ? 1 : 0}
      >
        {intl.formatMessage({ id: ETranslations.perp_setting_title })}
      </SizableText>
      <Switch
        testID="perps-simple-skip-order-confirm"
        size="small"
        value={settings.skipOrderConfirm}
        onChange={(value) => {
          setSettings((previous) => ({
            ...previous,
            skipOrderConfirm: value,
          }));
        }}
      />
    </XStack>
  );
}

function SimpleOrderHeader({
  coin,
  title,
  width,
  onPress,
}: {
  coin: string;
  title: string;
  width: number;
  onPress: () => void;
}) {
  const { midPrice, midPriceBN } = useTradingPrice({ perpCoin: coin });
  const [assetCtx] = usePerpsActiveAssetCtxAtom();
  const previousPrice = new BigNumber(assetCtx?.ctx?.prevDayPrice ?? 0);
  const change =
    assetCtx?.coin === coin && previousPrice.gt(0) && midPriceBN.gt(0)
      ? midPriceBN.minus(previousPrice).div(previousPrice).times(100)
      : undefined;
  const changeLabel = change?.isFinite()
    ? `${change.gte(0) ? '+' : ''}${change.toFixed(2)}%`
    : '--';
  const directionColor = change?.gte(0) ? '$textSuccess' : '$textCritical';
  const changeColor = change?.isFinite() ? directionColor : '$textSubdued';
  return (
    <SimpleMarketHeader
      testID="perps-simple-order-token-selector"
      coin={coin}
      title={title}
      width={width}
      price={midPriceBN.gt(0) ? simplePrice(midPrice) : '--'}
      changeLabel={changeLabel}
      changeColor={changeColor}
      onPress={onPress}
    />
  );
}

function SimpleOrderContent() {
  const sourcePage = useOverlayPageScope();
  const isModal = useIsModalPage();
  const headerHeight = useHeaderHeight();
  const headerInset =
    platformEnv.isNativeIOS26Plus && !isModal ? headerHeight : 0;
  const themeVariant = useThemeVariant();
  const simplePageBackground =
    themeVariant === 'light' ? '$bgSubdued' : '$bgApp';
  const route =
    useRoute<
      RouteProp<IModalPerpParamList, EModalPerpRoutes.MobilePerpSimpleOrder>
    >();
  const navigation = useAppNavigation();
  const theme = useTheme();
  const headerBackgroundColor =
    themeVariant === 'light' ? theme.bgSubdued.val : theme.bgApp.val;
  const sliderFillColors = useMemo<[string, string, string]>(
    () =>
      themeVariant === 'light'
        ? [theme.neutral2.val, theme.neutral3.val, theme.neutral4.val]
        : [theme.neutral1.val, theme.neutral2.val, theme.neutral3.val],
    [
      themeVariant,
      theme.neutral1.val,
      theme.neutral2.val,
      theme.neutral3.val,
      theme.neutral4.val,
    ],
  );
  const sliderFillBackground = useMemo(
    () =>
      resolveDottedSliderColor(
        '#00000000',
        theme.neutral3.val,
        headerBackgroundColor,
      ),
    [theme.neutral3.val, headerBackgroundColor],
  );
  const headerStyle = useMemo(
    () => ({ backgroundColor: headerBackgroundColor }),
    [headerBackgroundColor],
  );
  const side = route.params.side;
  const intl = useIntl();
  const { width, height } = useTabSceneWindow();
  const compactWindow = height - headerInset < 740;
  const [body, setBody] = useState<{ width: number; height: number }>();
  const [summaryExtra, setSummaryExtra] = useState(0);
  const androidHeight =
    platformEnv.isNativeAndroid && body ? body.height : Infinity;
  const compactLayout =
    compactWindow || androidHeight < ANDROID_FULL_ORDER_HEIGHT + summaryExtra;
  const compactOverflow =
    androidHeight < ANDROID_COMPACT_ORDER_HEIGHT + summaryExtra;
  const keypadBesideForm =
    platformEnv.isNativeAndroid &&
    (body?.width ?? 0) >= ANDROID_TWO_COLUMN_WIDTH
      ? compactOverflow
      : (body?.height ?? Infinity) < (compactWindow ? 320 : 400);
  // A narrow sheet cannot fit two usable columns. Reclaim up to 32dp of spacing.
  const tight = compactOverflow && !keypadBesideForm;
  const compactGap = tight ? '$0' : '$2';
  const compactPadding = tight ? 4 : 8;
  const summaryPadding = compactLayout ? compactPadding : 12;
  const handleSummaryLayout = useCallback(
    ({ nativeEvent: { layout } }: LayoutChangeEvent) => {
      // A narrower card wraps more text. Only measure the stacked form.
      if (keypadBesideForm) return;
      const base = 3 * 32 + 2 * summaryPadding;
      setSummaryExtra(Math.max(0, Math.ceil(layout.height) - base));
    },
    [keypadBesideForm, summaryPadding],
  );
  const handleBodyLayout = useCallback(
    ({ nativeEvent: { layout } }: LayoutChangeEvent) => {
      // In two columns the action uses the form column and frees its footer height.
      setBody({
        width: layout.width,
        height: layout.height - (keypadBesideForm ? ORDER_ACTION_HEIGHT : 0),
      });
    },
    [keypadBesideForm],
  );
  const nativeAmountMaxFontSize = compactLayout ? 48 : 64;
  const confirmDialogRef = useRef<
    ReturnType<typeof showOrderConfirmDialog> | undefined
  >(undefined);
  const optionsDialogRef = useRef<ReturnType<typeof Dialog.show> | undefined>(
    undefined,
  );
  const openOptionsDialog = useCallback(
    (show: (onClose: () => void) => ReturnType<typeof Dialog.show>) => {
      if (optionsDialogRef.current) return;
      const dialog = show(() => {
        if (optionsDialogRef.current === dialog)
          optionsDialogRef.current = undefined;
      });
      optionsDialogRef.current = dialog;
    },
    [],
  );
  const closePageDialogs = useCallback(() => {
    void optionsDialogRef.current?.close();
    optionsDialogRef.current = undefined;
    void confirmDialogRef.current?.close();
  }, []);
  const mountedRef = useRef(true);
  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      closePageDialogs();
    };
  }, [closePageDialogs]);
  const amountInputRef = useRef<IAutoSizeAmountInputRef>(null);
  const nativeNavigation =
    useNavigation<StackNavigationProp<IModalPerpParamList>>();
  const scope = useSimpleScope();
  const [openedScope, setOpenedScope] = useState<string>();
  const [orderSettings, setOrderSettings] = useState<
    ISimpleOrderType & { scope: string }
  >({ scope, type: 'market', price: '' });
  const [draft, setDraft] = usePerpsSimpleDraftAtom();
  const [tradingPreferences, setTradingPreferences] =
    usePerpsTradingPreferencesAtom();
  const [perpsSettings, setPerpsSettings] = usePerpsCustomSettingsAtom();
  const [tradingSubmitting] = useTradingLoadingAtom();
  const [directSubmitting, setDirectSubmitting] = useState(false);
  const directSubmitLock = useRef<IDirectOrderRequest | undefined>(undefined);
  const submitting = tradingSubmitting || directSubmitting;
  const focused = useIsFocused();
  const simpleAvailable = isPerpsSimpleModeAvailable();
  const pageActive =
    focused &&
    getPerpsTradingUiMode(perpsSettings.mobileTradingMode) === 'simple';
  const marketFocus = useSimpleMarketFocus(route.params.coin, pageActive);
  const { popStack, popToTop } = navigation;
  const exitSimpleMode = useCallback(
    () => (isModal ? exitPerpPairModal(popStack) : popToTop()),
    [isModal, popStack, popToTop],
  );
  useEffect(() => {
    if (!focused || pageActive || submitting) return;
    if (!simpleAvailable) {
      closePageDialogs();
      exitSimpleMode();
      return;
    }
    let current = true;
    void perpsCustomSettingsAtom.ready().then(async () => {
      const settings = await perpsCustomSettingsAtom.get();
      if (
        current &&
        settings.mobileTradingMode !== 'simple' &&
        nativeNavigation.isFocused()
      ) {
        closePageDialogs();
        exitSimpleMode();
      }
    });
    return () => {
      current = false;
    };
  }, [
    closePageDialogs,
    exitSimpleMode,
    focused,
    nativeNavigation,
    pageActive,
    simpleAvailable,
    submitting,
  ]);
  const [account] = usePerpsActiveAccountAtom();
  const [{ perpConfigCommon }] = usePerpsCommonConfigPersistAtom();

  const selectionResolved = useIsPerpsAccountSelectionResolved();
  const [instrument] = useActiveTradeInstrumentAtom();
  useEffect(() => {
    if (
      !openedScope &&
      selectionResolved &&
      account.accountAddress &&
      marketFocus.matches
    ) {
      setOpenedScope(scope);
    }
  }, [
    openedScope,
    selectionResolved,
    account.accountAddress,
    marketFocus.matches,
    scope,
  ]);
  const [asset] = usePerpsActiveAssetAtom();
  const [assetCtx] = usePerpsActiveAssetCtxAtom();
  const {
    liveData: assetData,
    capacity,
    pending,
    scope: leverageScope,
    setRequests: setPendingLeverage,
  } = usePerpsOrderAssetData(true, route.params.coin, account.accountAddress);
  const submitReviewed = useSubmitReviewedPerpsOrder(capacity?.leverage);
  const [summary] = usePerpsActiveAccountSummaryAtom();
  const getAggressiveLimitPriceWarning = useGetAggressiveLimitPriceWarning();
  const { showDepositWithdrawModal, isDepositDisabled } =
    useShowDepositWithdrawModal('tradingPanel');
  const orderSubmittedRef = useRef(false);
  const { midPrice = '' } = useTradingPrice({
    perpCoin: route.params.coin,
  });
  const accountAddress = account.accountAddress ?? undefined;
  const assetId = asset.assetId;
  const scopeReady =
    scope === openedScope &&
    instrument.mode === 'perp' &&
    instrument.coin === route.params.coin &&
    asset.coin === route.params.coin &&
    assetId !== undefined &&
    assetId === instrument.assetId &&
    asset.universe?.szDecimals !== undefined &&
    Boolean(assetData) &&
    (!assetCtx || assetCtx.coin === route.params.coin) &&
    summary?.accountAddress?.toLowerCase() === accountAddress?.toLowerCase() &&
    selectionResolved;
  const pageState = {
    scope,
    scopeReady,
    pageActive,
    submitting,
  };
  const pageRef = useRef(pageState);
  pageRef.current = pageState;
  useEffect(() => {
    if (!pageActive || (openedScope && scope !== openedScope))
      closePageDialogs();
  }, [closePageDialogs, openedScope, pageActive, scope]);
  const canEditDialog = useCallback((dialogScope: string) => {
    const page = pageRef.current;
    return (
      mountedRef.current &&
      page.pageActive &&
      !page.submitting &&
      page.scope === dialogScope
    );
  }, []);
  const coinLabel = parseDexCoin(route.params.coin).displayName;
  const orderType =
    orderSettings.scope === scope ? orderSettings.type : 'market';
  const orderPrice = orderType === 'limit' ? orderSettings.price : midPrice;
  const orderPriceBN = useMemo(() => new BigNumber(orderPrice), [orderPrice]);
  const scopedDraft =
    draft?.scope === scope && draft.side === side ? draft : undefined;
  const inputUnit =
    scopedDraft?.inputUnit ?? tradingPreferences.simpleSizeInputUnit ?? 'usd';
  const amountDecimals =
    inputUnit === 'token' ? (asset.universe?.szDecimals ?? 0) : 2;
  const liveCapacityReady = hasTradeCapacity(assetData, side);
  // The matching frame at acknowledgement can still belong to an earlier write.
  const targetConfirmed =
    pending &&
    !pending.writing &&
    assetData !== pending.frameAtAck &&
    scopeReady &&
    liveCapacityReady &&
    sameLeverage(pending.target, assetData?.leverage);
  useLayoutEffect(() => {
    if (!targetConfirmed) return;
    replaceSimplePendingLeverage(setPendingLeverage, leverageScope, pending);
  }, [leverageScope, pending, setPendingLeverage, targetConfirmed]);
  useEffect(() => {
    if (!pending || pending.writing || !accountAddress) return;
    const timer = setInterval(() => {
      if (getSimpleLeverageRequests()?.[leverageScope] === pending) {
        void reconcileSimpleLeverage(
          { scope: leverageScope, coin: route.params.coin, accountAddress },
          pending,
          setPendingLeverage,
        );
      }
    }, LEVERAGE_RECONCILE_INTERVAL_MS);
    return () => clearInterval(timer);
  }, [
    accountAddress,
    leverageScope,
    pending,
    route.params.coin,
    setPendingLeverage,
  ]);
  const sideCapacity = new BigNumber(
    capacity?.maxTradeSzs?.[side === 'long' ? 0 : 1] ?? '',
  );
  const leverage = liveCapacityReady ? (capacity?.leverage.value ?? 0) : 0;
  const dialogSetting = pending?.target ?? assetData?.leverage;
  const mode = dialogSetting?.type;
  useLayoutEffect(() => {
    if (!pageActive || !scopeReady) return;
    const cancelPendingQuote = () => {
      const request = directSubmitLock.current;
      if (request?.phase === 'quote') request.phase = 'cancelled';
    };
    const unsubscribeBlur = nativeNavigation.addListener(
      'blur',
      cancelPendingQuote,
    );
    const unsubscribeTransition = nativeNavigation.addListener(
      'transitionStart',
      ({ data }) => {
        if (data.closing) cancelPendingQuote();
      },
    );
    return () => {
      unsubscribeBlur();
      unsubscribeTransition();
      cancelPendingQuote();
      void confirmDialogRef.current?.close();
    };
  }, [
    nativeNavigation,
    pageActive,
    scopeReady,
    scope,
    instrument.assetId,
    leverage,
    mode,
  ]);
  const maxSize = computeMaxTradeSize({
    side,
    price: orderPrice,
    markPrice: capacity?.markPx,
    maxTradeSzs: scopeReady ? capacity?.maxTradeSzs : undefined,
    leverageValue: leverage,
    szDecimals: asset.universe?.szDecimals,
  }).toFixed();
  const percent =
    scopedDraft?.source === 'percent' ? scopedDraft.sizePercent : undefined;
  const percentTokenAmount = resolveTradingSizeBN({
    sizeInputMode: EPerpsSizeInputMode.SLIDER,
    sizePercent: percent,
    side,
    maxSize,
    szDecimals: asset.universe?.szDecimals,
  });
  let amount = scopedDraft?.source === 'manual' ? scopedDraft.inputAmount : '';
  if (percentTokenAmount.gt(0)) {
    let displayValue = percentTokenAmount;
    if (inputUnit !== 'token') displayValue = displayValue.times(orderPriceBN);
    if (inputUnit === 'margin') displayValue = displayValue.div(leverage);
    if (displayValue.isFinite()) {
      const rounded = displayValue.decimalPlaces(
        amountDecimals,
        BigNumber.ROUND_DOWN,
      );
      amount =
        platformEnv.isNative && inputUnit !== 'token' && rounded.gt(0)
          ? rounded.toFixed(amountDecimals)
          : rounded.toFixed();
    }
  }
  // Advance on every accepted key, even before React commits the draft.
  const amountRef = useRef(amount);
  amountRef.current = amount;
  const amountShake = useSharedValue(0);
  const amountShakeStyle = useAnimatedStyle(() => ({
    transform: [{ translateX: amountShake.value }],
  }));
  const validateAmount = useCallback(
    (value: string) => {
      const valid = validateSimpleAmountInput(
        value,
        amountDecimals,
        inputUnit,
        amountRef.current,
      );
      if (!valid) {
        Haptics.warning();
        cancelAnimation(amountShake);
        amountShake.value = 0;
        amountShake.value = withSequence(
          withTiming(-6, { duration: 45 }),
          withTiming(6, { duration: 45 }),
          withTiming(-3, { duration: 45 }),
          withTiming(0, { duration: 45 }),
        );
      }
      return valid;
    },
    [amountDecimals, amountShake, inputUnit],
  );
  const marginBN = new BigNumber(amount || 0)
    .times(inputUnit === 'token' ? orderPriceBN : 1)
    .div(inputUnit === 'margin' ? 1 : leverage || 1);
  const hasPositiveMargin = marginBN.isFinite() && marginBN.gt(0);
  const setAmount = useCallback(
    (value: string) => {
      if (submitting || !validateAmount(value)) return false;
      if (value === amountRef.current) return true;
      amountRef.current = value;
      setDraft({
        scope,
        side,
        source: 'manual',
        inputAmount: value,
        inputUnit,
      });
      return true;
    },
    [inputUnit, scope, setDraft, side, submitting, validateAmount],
  );
  const amountKeypad = usePerpsAmountKeypad(
    amount,
    setAmount,
    Boolean(platformEnv.isNative && !submitting),
    amountDecimals,
    `${scope}:${side}:${inputUnit}`,
  );
  const showSettings = useCallback(() => {
    if (!canEditDialog(scope)) return;
    openOptionsDialog((onClose) => {
      const dialog = Dialog.show({
        onClose,
        title: intl.formatMessage({ id: ETranslations.global_settings }),
        showFooter: false,
        contentContainerProps: { pb: '$1' },
        renderContent: (
          <YStack gap="$4">
            <SimpleOrderUnitSetting
              value={inputUnit}
              onChange={(unit) => {
                if (!canEditDialog(scope)) return;
                setTradingPreferences((prev) => ({
                  ...prev,
                  simpleSizeInputUnit: unit,
                }));
                setDraft({
                  scope,
                  side,
                  source: 'manual',
                  inputAmount: '',
                  inputUnit: unit,
                });
              }}
            />
            <SimpleOrderConfirmationSetting />
            <Button
              testID="perps-simple-order-go-pro"
              variant="tertiary"
              size="small"
              minHeight={40}
              disabled={submitting}
              childrenAsText={false}
              iconAfter="ChevronRightSmallOutline"
              onPress={async () => {
                if (submitting) return;
                await dialog.close();
                if (!mountedRef.current || !nativeNavigation.isFocused())
                  return;
                if (perpsSettings.mobileTradingMode === 'simple') {
                  defaultLogger.perp.common.perpTradingModeSwitch({
                    fromMode: 'simple',
                    toMode: 'pro',
                    source: 'orderSettings',
                  });
                }
                setPerpsSettings((previous) => ({
                  ...previous,
                  mobileTradingMode: 'pro',
                  mobileTradingModeSource: 'orderSettings',
                }));
              }}
            >
              <SizableText
                size="$bodySm"
                color="$textSubdued"
                textAlign="center"
                flexShrink={1}
              >
                {intl.formatMessage({
                  id: ETranslations.perp_simple_more_order_types__desc,
                })}
              </SizableText>
            </Button>
          </YStack>
        ),
      });
      return dialog;
    });
  }, [
    openOptionsDialog,
    canEditDialog,
    inputUnit,
    intl,
    nativeNavigation,
    perpsSettings.mobileTradingMode,
    scope,
    setDraft,
    setPerpsSettings,
    setTradingPreferences,
    side,
    submitting,
  ]);
  const renderHeaderRight = useCallback(
    () => (
      <HeaderIconButton
        icon="SettingsOutline"
        title={intl.formatMessage({ id: ETranslations.global_settings })}
        onPress={showSettings}
        disabled={submitting}
        testID="perps-simple-order-settings"
      />
    ),
    [intl, showSettings, submitting],
  );
  const preview = getSimpleOrderPreview({
    // The rounded fiat display must not be converted back into the order size.
    inputAmount: percent !== undefined ? percentTokenAmount.toFixed() : amount,
    inputUnit: percent !== undefined ? 'token' : inputUnit,
    price: orderPrice,
    leverage,
    szDecimals: asset.universe?.szDecimals ?? 0,
    maxSize,
  });
  // Keep the form usable during transient disconnects; validate live market
  // data when reviewing an order, just like the professional trading panel.
  const ready =
    pageActive &&
    scopeReady &&
    leverage > 0 &&
    Boolean(mode) &&
    orderPriceBN.isFinite() &&
    orderPriceBN.gt(0);
  const validation =
    ready && hasPositiveMargin && preview.error
      ? ORDER_VALIDATION[preview.error]
      : undefined;
  const minimumAmount =
    validation === ORDER_VALIDATION.minimumOrderValue
      ? getPerpsMinimumOrderSuggestion({
          price: orderPrice,
          szDecimals: asset.universe?.szDecimals ?? 0,
          minimumNotional: 10,
          inputMode: inputUnit,
          leverage,
          symbol: coinLabel,
        })
      : undefined;
  const validationMessage = validation
    ? intl.formatMessage(
        { id: minimumAmount ? ETranslations.perp_size_least : validation },
        { amount: minimumAmount?.label },
      )
    : undefined;
  const scopeChanged = Boolean(openedScope && scope !== openedScope);
  const readinessLabel = intl.formatMessage({
    id: scopeChanged
      ? ETranslations.perp_simple_reopen_order__action
      : ETranslations.tray_loading_title,
  });
  const marginModeLabel = intl.formatMessage({
    id:
      mode === 'cross'
        ? ETranslations.perp_trade_cross
        : ETranslations.perp_trade_isolated,
  });
  const tradingDisabled = Boolean(
    perpConfigCommon?.disablePerpActionPerp || perpConfigCommon?.ipDisablePerp,
  );
  const tradingDisabledLabel = tradingDisabled
    ? intl.formatMessage({
        id: perpConfigCommon?.ipDisablePerp
          ? ETranslations.trading_unavailable__action
          : ETranslations.perp_button_disable_perp,
      })
    : undefined;
  const loadingOrderData =
    pageActive && !ready && !scopeChanged && !tradingDisabled && !submitting;
  const canSubmit = ready && !preview.error && !submitting && !tradingDisabled;
  const showDeposit =
    !tradingDisabled &&
    ready &&
    (preview.error === 'insufficientMargin' ||
      (percent !== undefined && percent > 0 && sideCapacity.isZero()));
  const tradeButtonVariant = side === 'long' ? 'accent' : 'destructive';
  const depositLabel = showDeposit
    ? intl.formatMessage({
        id: ETranslations.perp_simple_insufficient_margin_top_up__action,
      })
    : undefined;
  const formData: ITradingFormData = {
    side,
    type: orderType,
    orderMode: 'standard',
    price: orderPrice,
    size: preview.size.toFixed(),
    sizeInputMode: EPerpsSizeInputMode.MANUAL,
    sizePercent: 0,
    leverage,
    hasTpsl: false,
    tpTriggerPx: '',
    slTriggerPx: '',
    tpGainPercent: '',
    slLossPercent: '',
  };
  const liqPrice = useLiquidationPrice({
    side,
    size: preview.size,
    formDataOverride: formData,
  });
  useLayoutEffect(
    () =>
      nativeNavigation.addListener('beforeRemove', (event) => {
        if (
          !orderSubmittedRef.current &&
          (tradingSubmitting ||
            directSubmitLock.current?.phase === 'dispatching')
        ) {
          event.preventDefault();
        }
      }),
    [nativeNavigation, tradingSubmitting],
  );
  const directionLabel = intl.formatMessage({
    id: side === 'long' ? ETranslations.perp_long : ETranslations.perp_short,
  });
  const orderTitle = `${directionLabel} ${coinLabel}`;
  const headerWidth = Math.max(100, Math.min(264, width - 152));
  const openTokenSelector = useCallback(() => {
    if (submitting || directSubmitLock.current || confirmDialogRef.current)
      return;
    amountInputRef.current?.blur();
    void dismissKeyboardWithDelay();
    navigation.push(EModalPerpRoutes.MobileTokenSelector);
  }, [navigation, submitting]);
  const renderHeaderTitle = useCallback(
    () => (
      <PerpsProviderMirror>
        <SimpleOrderHeader
          coin={route.params.coin}
          title={orderTitle}
          width={headerWidth}
          onPress={openTokenSelector}
        />
      </PerpsProviderMirror>
    ),
    [headerWidth, route.params.coin, orderTitle, openTokenSelector],
  );
  const [returnScope, setReturnScope] = useState<string>();
  const returnToMarket = useCallback(
    (submittedScope: string) => {
      if (
        !mountedRef.current ||
        pageRef.current.scope !== submittedScope ||
        !nativeNavigation.isFocused()
      )
        return;
      const state = nativeNavigation.getState();
      const previousRoute = state?.routes[(state?.index ?? 0) - 1];
      const previousMarketParams = previousRoute?.params as
        | IModalPerpParamList[EModalPerpRoutes.MobilePerpSimpleMarket]
        | undefined;
      if (
        previousRoute?.name === EModalPerpRoutes.MobilePerpSimpleMarket &&
        previousMarketParams?.coin === route.params.coin
      ) {
        navigation.pop();
      } else {
        navigation.replace(EModalPerpRoutes.MobilePerpSimpleMarket, {
          coin: route.params.coin,
        });
      }
    },
    [nativeNavigation, navigation, route.params.coin],
  );
  useEffect(() => {
    if (!returnScope) return;
    if (!pageActive || scope !== returnScope) {
      setReturnScope(undefined);
      return;
    }
    if (submitting) return;
    setReturnScope(undefined);
    returnToMarket(returnScope);
  }, [pageActive, returnScope, returnToMarket, scope, submitting]);

  const reviewOrder = async () => {
    if (!canSubmit || confirmDialogRef.current || directSubmitLock.current) {
      return;
    }
    const { isReady } = getCurrentPerpsMarketDataFreshness();
    // TradingGuardWrapper only renders this action for an enabled account.
    // Count the intent once, before the direct and confirmation paths diverge.
    defaultLogger.perp.common.perpTradeButtonClick({
      tradingUiMode: 'simple',
      side,
      symbol: route.params.coin,
      orderType,
      priceMode: orderType === 'market' ? 'market' : 'manualLimit',
      buttonState: 'readyToTrade',
      isTradingEnabled: true,
      validationState: isReady ? 'valid' : 'invalid',
      localInvalidReason: isReady ? undefined : 'marketDataUnavailable',
      leverage,
      orderValue:
        preview.value.isFinite() && preview.value.gt(0)
          ? preview.value.toNumber()
          : undefined,
      hasTpsl: formData.hasTpsl,
      reduceOnly: false,
    });
    if (!isReady) {
      Toast.error({
        title: intl.formatMessage({ id: ETranslations.perp_offline }),
        message: intl.formatMessage({ id: ETranslations.perps_offline_moblie }),
      });
      return;
    }
    amountInputRef.current?.blur();
    void dismissKeyboardWithDelay();
    const onOrderSuccess = () => {
      orderSubmittedRef.current = true;
      setDraft((current) => (current?.scope === scope ? undefined : current));
      if (platformEnv.isNativeAndroid) {
        // Commit the amount reset and submit cleanup before removing the screen.
        if (mountedRef.current) setReturnScope(scope);
      } else {
        returnToMarket(scope);
      }
    };
    const aggressiveLimitPriceWarning = getAggressiveLimitPriceWarning({
      coin: route.params.coin,
      formData,
      side,
      price: orderPrice,
    });
    if (
      !shouldShowOrderConfirm({
        skipOrderConfirm: perpsSettings.skipOrderConfirm,
        aggressiveLimitPriceWarning,
      })
    ) {
      const request: IDirectOrderRequest = { phase: 'quote' };
      orderSubmittedRef.current = false;
      directSubmitLock.current = request;
      setDirectSubmitting(true);
      try {
        const submitted = await submitReviewed({
          coin: route.params.coin,
          addPositionAccountAddress: route.params.addPositionAccountAddress,
          shouldIgnore: () =>
            request.phase === 'cancelled' || !nativeNavigation.isFocused(),
          onDispatch: () => {
            request.phase = 'dispatching';
          },
          assetId,
          expectedAccountAddress: accountAddress,
          tradingUiMode: 'simple',
          formData,
          price: orderPrice,
        });
        if (submitted) onOrderSuccess();
      } catch {
        // submitOrder surfaces errors with a toast; keep the draft for retry.
      } finally {
        directSubmitLock.current = undefined;
        if (mountedRef.current) setDirectSubmitting(false);
      }
      return;
    }
    // The confirmation is a global overlay. Let it close before resetting
    // the Android ticket, including when dismissal starts during submission.
    let returnAfterDismiss = false;
    confirmDialogRef.current = showOrderConfirmDialog({
      sourcePage: { hostKey: sourcePage.hostKey, ownerKey: route.key },
      intl,
      expectedCoin: route.params.coin,
      expectedAccountAddress: accountAddress,
      tradingUiMode: 'simple',
      formData,
      price: orderPrice,
      aggressiveLimitPriceWarning,
      addPositionAccountAddress: route.params.addPositionAccountAddress,
      onConfirmSuccess: () => {
        if (platformEnv.isNativeAndroid && confirmDialogRef.current) {
          returnAfterDismiss = true;
        } else {
          onOrderSuccess();
        }
      },
      onDismiss: () => {
        confirmDialogRef.current = undefined;
        if (returnAfterDismiss) onOrderSuccess();
      },
    });
  };
  const leverageControl = (
    <Button
      testID="perps-simple-leverage"
      variant="secondary"
      bg="$neutral3"
      borderRadius="$full"
      size="small"
      minHeight={28}
      px="$2"
      py="$0.5"
      hitSlop={8}
      mx="$0"
      my="$0"
      disabled={!scopeReady || submitting || tradingDisabled}
      {...(loadingOrderData && { opacity: 1 })}
      onPress={() => {
        if (
          !canEditDialog(scope) ||
          !scopeReady ||
          tradingDisabled ||
          assetId === undefined ||
          !accountAddress ||
          !mode
        )
          return;
        openOptionsDialog((onClose) =>
          showSimpleLeverageDialog(
            {
              scope: leverageScope,
              coin: route.params.coin,
              accountAddress,
              assetId,
              leverage: dialogSetting.value,
              mode,
              maxLeverage: asset.universe?.maxLeverage ?? 1,
              onlyIsolated: Boolean(
                asset.universe?.onlyIsolated ||
                asset.universe?.marginMode === 'noCross' ||
                asset.universe?.marginMode === 'strictIsolated',
              ),
            },
            intl,
            onClose,
          ),
        );
      }}
      childrenAsText={false}
    >
      <SizableText size="$bodyMdMedium" color="$textSubdued">
        {scopeReady && dialogSetting
          ? `${marginModeLabel} ${dialogSetting.value}×`
          : '--'}
      </SizableText>
      <Icon
        name="ChevronTriangleDownSmallSolid"
        size="$3"
        color="$iconSubdued"
        ml="$1"
      />
    </Button>
  );
  const setPercent = (value: number) => {
    if (!ready || submitting) return;
    setDraft({
      scope,
      side,
      inputUnit,
      source: 'percent',
      sizePercent: value,
    });
  };
  const sliderDraftRef = useRef(draft);
  if (!openedScope && !marketFocus.matches) {
    return (
      <Page backgroundColor={simplePageBackground}>
        <Page.Header
          gestureEnabled={false}
          headerStyle={headerStyle}
          headerContainerBackgroundColor={headerBackgroundColor}
          title={orderTitle}
        />
        <Page.Body mt={headerInset} alignItems="center" justifyContent="center">
          {marketFocus.failed ? (
            <Button
              testID="perps-simple-order-market-retry"
              onPress={marketFocus.retry}
            >
              {intl.formatMessage({ id: ETranslations.global_retry })}
            </Button>
          ) : (
            <Spinner />
          )}
        </Page.Body>
      </Page>
    );
  }
  const orderAction = (
    <YStack
      height={ORDER_ACTION_HEIGHT}
      minHeight={ORDER_ACTION_HEIGHT}
      flexShrink={0}
    >
      {/* The order button answers a press with a light tap, as the buttons
          of the other keypad pages do */}
      <ButtonPressHapticProvider value={ImpactFeedbackStyle.Light}>
        <TradingGuardWrapper
          disabled={!selectionResolved}
          buttonSize="large"
          bypassEnableTradingGuard={tradingDisabled}
        >
          <PerpActionButton
            testID={
              validationMessage
                ? 'perps-simple-validation'
                : 'perps-simple-submit'
            }
            size="medium"
            height={ORDER_ACTION_HEIGHT}
            minHeight={ORDER_ACTION_HEIGHT}
            variant={showDeposit ? 'primary' : tradeButtonVariant}
            borderRadius="$full"
            disabled={
              showDeposit ? submitting || isDepositDisabled : !canSubmit
            }
            loading={loadingOrderData || submitting}
            accessibilityLabel={
              tradingDisabledLabel || depositLabel || validationMessage
            }
            onPress={
              showDeposit
                ? () => showDepositWithdrawModal('deposit')
                : reviewOrder
            }
          >
            {tradingDisabledLabel ||
              depositLabel ||
              validationMessage ||
              (ready ? orderTitle : readinessLabel)}
          </PerpActionButton>
        </TradingGuardWrapper>
      </ButtonPressHapticProvider>
    </YStack>
  );
  return (
    <Page backgroundColor={simplePageBackground}>
      <Page.Header
        gestureEnabled={false}
        headerStyle={headerStyle}
        headerContainerBackgroundColor={headerBackgroundColor}
        title={orderTitle}
        headerTitle={renderHeaderTitle}
        headerRight={renderHeaderRight}
      />
      <Page.Body
        mt={headerInset}
        minHeight={0}
        px="$5"
        flexDirection={keypadBesideForm ? 'row' : 'column'}
        gap={keypadBesideForm ? '$4' : undefined}
        onLayout={platformEnv.isNative ? handleBodyLayout : undefined}
      >
        <YStack flex={1} minHeight={0} minWidth={0}>
          <ScrollView
            flex={1}
            keyboardShouldPersistTaps="handled"
            contentContainerStyle={{
              flexGrow: 1,
              gap: compactLayout ? compactGap : '$4',
              pt: compactLayout ? compactGap : '$3',
            }}
          >
            {/* Keep the amount attached to one native parent during Android teardown. */}
            <YStack
              collapsable={platformEnv.isNativeAndroid ? false : undefined}
              flexGrow={1}
              minHeight={compactLayout ? 104 : 144}
              justifyContent="center"
              gap={compactLayout ? '$1' : '$2'}
            >
              <Animated.View style={amountShakeStyle}>
                <AutoSizeAmountInput
                  ref={amountInputRef}
                  testID="perps-simple-amount"
                  {...amountKeypad.inputProps}
                  inputAnimation={
                    platformEnv.isNative || scopedDraft?.source === 'percent'
                      ? 'instant'
                      : 'typing'
                  }
                  inlineTextAlignMode="center"
                  value={amount}
                  maxFontSize={
                    platformEnv.isNative ? nativeAmountMaxFontSize : undefined
                  }
                  tokenSymbol={inputUnit === 'token' ? coinLabel : undefined}
                  onChange={(value) => setAmount(value)}
                  validator={validateAmount}
                  inputProps={{
                    editable: !platformEnv.isNative && !submitting,
                    keyboardType: 'decimal-pad',
                    leftAddOnProps:
                      inputUnit === 'token' ? undefined : { label: '$' },
                  }}
                />
              </Animated.View>
              <XStack
                justifyContent="center"
                alignItems="center"
                gap="$2"
                flexWrap="wrap"
              >
                {leverageControl}
              </XStack>
            </YStack>
            <YStack
              {...simplePerpsCardStyle}
              onLayout={
                platformEnv.isNativeAndroid ? handleSummaryLayout : undefined
              }
              borderRadius="$4"
              px="$4"
              py={summaryPadding}
              gap="$0"
            >
              <SimpleValue
                compact
                label={intl.formatMessage({
                  id: ETranslations.perp_trade_order_type,
                })}
                value={
                  orderType === 'market'
                    ? intl.formatMessage({
                        id: ETranslations.perp_position_market,
                      })
                    : `${intl.formatMessage({ id: ETranslations.perp_position_limit })} ${simplePrice(orderPrice)}`
                }
                testID="perps-simple-order-type"
                disabled={!scopeReady || submitting}
                onPress={() => {
                  if (!canEditDialog(scope) || !pageRef.current.scopeReady)
                    return;
                  openOptionsDialog((onClose) =>
                    showSimpleOrderTypeDialog(
                      {
                        side,
                        value: {
                          type: orderType,
                          price:
                            orderSettings.scope === scope
                              ? orderSettings.price
                              : '',
                        },
                        coin: route.params.coin,
                        szDecimals: asset.universe?.szDecimals ?? 0,
                        onConfirm: (value) => {
                          if (
                            !canEditDialog(scope) ||
                            !pageRef.current.scopeReady
                          )
                            return;
                          setOrderSettings({ ...value, scope });
                        },
                      },
                      intl,
                      onClose,
                    ),
                  );
                }}
              />
              <SimpleValue
                compact
                singleLine={!(platformEnv.isNativeAndroid && keypadBesideForm)}
                label={intl.formatMessage({
                  id: ETranslations.perp_size_input_usd_order_size,
                })}
                value={
                  ready && preview.value.isFinite() && hasPositiveMargin
                    ? simpleUsd(preview.value)
                    : '--'
                }
              />
              <SimpleValue
                compact
                label={intl.formatMessage({
                  id: ETranslations.perp_est_liq_price,
                })}
                value={
                  ready && !preview.error && liqPrice
                    ? simplePrice(liqPrice)
                    : '--'
                }
              />
            </YStack>
          </ScrollView>
          <YStack mt={compactLayout ? compactGap : '$4'}>
            <DottedSlider
              activeColor={theme.neutral3.val}
              fillColors={sliderFillColors}
              fillBackgroundColor={sliderFillBackground}
              aria-label={intl.formatMessage({
                id: ETranslations.content__amount,
              })}
              value={percent ?? 0}
              onChange={setPercent}
              onSlideStart={() => {
                sliderDraftRef.current = draft;
              }}
              onSlideCancel={() => {
                if (scope === openedScope) setDraft(sliderDraftRef.current);
              }}
              min={0}
              max={100}
              segments={4}
              snapTapToSegment
              showBubble
              disabled={!ready || submitting}
              dimWhenDisabled={!loadingOrderData}
            />
          </YStack>
          {keypadBesideForm ? <YStack pt="$1">{orderAction}</YStack> : null}
        </YStack>
        {platformEnv.isNative ? (
          <YStack
            flex={keypadBesideForm ? 1 : undefined}
            minWidth={0}
            pt={compactLayout ? '$1' : '$2'}
            justifyContent={keypadBesideForm ? 'center' : undefined}
          >
            <AmountKeypadKeys
              testID="perps-simple-amount-keypad"
              size={compactLayout || keypadBesideForm ? 'compact' : 'default'}
              disabled={submitting}
              isEmpty={!amount}
              {...amountKeypad.keyProps}
            />
          </YStack>
        ) : null}
      </Page.Body>
      <Page.Footer>
        <YStack
          px="$5"
          pt={compactWindow ? '$1' : '$2'}
          pb={compactWindow ? '$2' : '$3'}
        >
          {keypadBesideForm ? null : orderAction}
        </YStack>
      </Page.Footer>
    </Page>
  );
}

export default function PerpSimpleOrder() {
  const route =
    useRoute<
      RouteProp<IModalPerpParamList, EModalPerpRoutes.MobilePerpSimpleOrder>
    >();
  return (
    <PerpsAccountSelectorProviderMirror>
      <PerpsProviderMirror>
        <SimpleOrderContent key={route.params.coin} />
      </PerpsProviderMirror>
    </PerpsAccountSelectorProviderMirror>
  );
}
