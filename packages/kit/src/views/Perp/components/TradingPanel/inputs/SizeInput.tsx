import {
  memo,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import type { MutableRefObject, Ref } from 'react';

import BigNumber from 'bignumber.js';
import { useIntl } from 'react-intl';

import { Divider, Icon, SizableText, XStack } from '@onekeyhq/components';
import type { IInputRef, IToastProps } from '@onekeyhq/components';
import type { IPerpsActiveAssetAtom } from '@onekeyhq/kit-bg/src/states/jotai/atoms';
import { usePerpsTradingPreferencesAtom } from '@onekeyhq/kit-bg/src/states/jotai/atoms';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import platformEnv from '@onekeyhq/shared/src/platformEnv';
import {
  formatWithPrecision,
  validateSizeInput,
} from '@onekeyhq/shared/src/utils/perpsUtils';
import type { EPerpsSizeInputMode } from '@onekeyhq/shared/types/hyperliquid';

import { SizeInputModeSelector } from '../selectors/SizeInputModeSelector';

import {
  canSkipPerpsSizePriceConversion,
  convertPerpsSizeDisplayValueToToken,
  getPerpsMinimumOrderSuggestion,
} from './sizeInputConversion';
import {
  MINIMUM_ACTION_TEST_ID,
  getSizeKeypadShortcuts,
} from './sizeKeypadShortcuts';
import { TradingFormInput } from './TradingFormInput';

import type { ISide } from '../selectors/TradeSideToggle';

type ISizeInputUnit = 'token' | 'usd' | 'margin';
const MINIMUM_ORDER_NOTIONAL = 10;

export type ISizeInputDisplayValueChangePayload = {
  inputMode: ISizeInputUnit;
  displayValue: string;
  tokenValue: string;
};

export type ISizeInputMinimumOrderAction = {
  amountLabel: string;
  label: string;
  onPress: () => void;
  forPrice?: (price: BigNumber) => ISizeInputMinimumOrderAction | undefined;
};

export function getMinimumOrderToastActionProps(
  action?: ISizeInputMinimumOrderAction,
  actionLabel?: string,
): Pick<IToastProps, 'duration' | 'actionsAlign' | 'actions'> {
  if (platformEnv.isNativeIOS || !action || !actionLabel) return {};
  return {
    duration: 3000,
    actionsAlign: 'left' as const,
    actions: {
      testID: 'perp-minimum-order-toast-action',
      variant: 'primary',
      label: actionLabel,
      onPress: action.onPress,
    },
  };
}

interface ISizeInputProps {
  testID?: string;
  value: string;
  side: ISide;
  symbol: string;
  onChange: (value: string) => void;
  bboUsdAmount?: string;
  onBboUsdAmountChange?: (amount?: string) => void;
  onDisplayValueChange?: (payload: ISizeInputDisplayValueChangePayload) => void;
  activeAsset: IPerpsActiveAssetAtom;
  isAssetCtxReady: boolean;
  referencePrice: string;
  sizeInputMode: EPerpsSizeInputMode;
  sliderPercent: number;
  onSliderPercentChange?: (percent: number) => void;
  sliderDisabled?: boolean;
  onRequestManualMode?: () => void;
  error?: string;
  disabled?: boolean;
  label?: string;
  isMobile?: boolean;
  leverage: number;
  minimumOrderNotional?: number;
  allowMarginInput?: boolean;
  ifOnDialog?: boolean;
  inputRef?: Ref<IInputRef>;
  minimumOrderActionRef?: MutableRefObject<
    ISizeInputMinimumOrderAction | undefined
  >;
}

export const SizeInput = memo(
  ({
    testID,
    value,
    onChange,
    bboUsdAmount,
    onBboUsdAmountChange,
    onDisplayValueChange,
    symbol,
    activeAsset,
    isAssetCtxReady,
    referencePrice,
    sizeInputMode,
    sliderPercent,
    onSliderPercentChange,
    sliderDisabled,
    onRequestManualMode,
    error,
    disabled = false,
    side: _side,
    label,
    isMobile = false,
    leverage,
    minimumOrderNotional = MINIMUM_ORDER_NOTIONAL,
    allowMarginInput = true,
    ifOnDialog = false,
    inputRef,
    minimumOrderActionRef,
  }: ISizeInputProps) => {
    const intl = useIntl();
    const szDecimals = activeAsset?.universe?.szDecimals ?? 2;
    const isDisabled = disabled || !isAssetCtxReady || !activeAsset;

    const [tradingPreferences, setTradingPreferences] =
      usePerpsTradingPreferencesAtom();
    const rawInputMode: ISizeInputUnit =
      tradingPreferences.sizeInputUnit ?? 'usd';
    const inputMode: ISizeInputUnit =
      !allowMarginInput && rawInputMode === 'margin' ? 'usd' : rawInputMode;
    const setInputMode = useCallback(
      (mode: 'token' | 'usd' | 'margin') => {
        setTradingPreferences((prev) => ({
          ...prev,
          sizeInputUnit: !allowMarginInput && mode === 'margin' ? 'usd' : mode,
        }));
      },
      [allowMarginInput, setTradingPreferences],
    );

    const [tokenAmount, setTokenAmount] = useState('');
    const [usdAmount, setUsdAmount] = useState('');
    const [marginAmount, setMarginAmount] = useState('');
    const [isUserTyping, setIsUserTyping] = useState(false);

    const prevInputModeRef = useRef(inputMode);
    const prevValueRef = useRef(value);
    const prevBboUsdRef = useRef(bboUsdAmount);
    const prevPriceRef = useRef(referencePrice);
    const prevLeverageRef = useRef(leverage);
    const preserveRawInputOnEmptyValueRef = useRef<'usd' | 'margin' | null>(
      null,
    );
    const lastEditRef = useRef<{ unit: ISizeInputUnit; value: string } | null>(
      null,
    );

    const isSliderMode = sizeInputMode === 'slider';
    const replacePercentage = isSliderMode && Boolean(onSliderPercentChange);

    const displayedUsd =
      !isSliderMode && inputMode === 'usd' ? usdAmount : undefined;
    useLayoutEffect(() => {
      onBboUsdAmountChange?.(displayedUsd);
    }, [displayedUsd, onBboUsdAmountChange]);

    const priceBN = useMemo(
      () => new BigNumber(referencePrice),
      [referencePrice],
    );
    const hasValidPrice = useMemo(
      () => priceBN.isFinite() && priceBN.gt(0),
      [priceBN],
    );
    const leverageBN = useMemo(() => new BigNumber(leverage || 1), [leverage]);

    // Helper: Calculate USD from Token
    // Use ROUND_DOWN to match HL website behavior (truncate, never round up).
    const calcUsdFromToken = useCallback(
      (tokenValue: string) => {
        if (!hasValidPrice) return '';
        const tokenBN = new BigNumber(tokenValue);
        if (!tokenBN.isFinite()) return '';
        return formatWithPrecision(
          tokenBN.multipliedBy(priceBN),
          2,
          true,
          BigNumber.ROUND_DOWN,
        );
      },
      [hasValidPrice, priceBN],
    );

    // Helper: Calculate Token from USD
    // Wire-safe size MUST be floor-truncated to szDecimals (HL lot size rule),
    // otherwise we may submit a size whose actual notional exceeds the user's
    // typed USD amount (root cause of the "input $10 → estimate $10.44" bug).
    const calcTokenFromUsd = useCallback(
      (usdValue: string) =>
        convertPerpsSizeDisplayValueToToken({
          displayValue: usdValue,
          inputMode: 'usd',
          referencePrice,
          leverage,
          szDecimals,
        }),
      [leverage, referencePrice, szDecimals],
    );

    const calcMarginFromToken = useCallback(
      (tokenValue: string) => {
        if (!hasValidPrice) return '';
        const tokenBN = new BigNumber(tokenValue);
        if (!tokenBN.isFinite()) return '';
        const marginValue = tokenBN.multipliedBy(priceBN).dividedBy(leverageBN);
        return formatWithPrecision(marginValue, 2, true, BigNumber.ROUND_DOWN);
      },
      [hasValidPrice, priceBN, leverageBN],
    );

    const calcTokenFromMargin = useCallback(
      (marginValue: string) =>
        convertPerpsSizeDisplayValueToToken({
          displayValue: marginValue,
          inputMode: 'margin',
          referencePrice,
          leverage,
          szDecimals,
        }),
      [leverage, referencePrice, szDecimals],
    );

    const sliderDisplay = useMemo(() => {
      if (!isSliderMode) return '';
      if (!Number.isFinite(sliderPercent)) return '0%';
      return `${new BigNumber(sliderPercent || 0).toFixed()}%`;
    }, [isSliderMode, sliderPercent]);

    // Effect: Slider mode reset
    useEffect(() => {
      if (isSliderMode) {
        setTokenAmount('');
        setUsdAmount('');
        setMarginAmount('');
        prevValueRef.current = '';
        lastEditRef.current = null;
        setIsUserTyping(false);
      }
    }, [isSliderMode]);

    // Effect: Sync external value changes + Token→USD/Margin calculation
    useEffect(() => {
      const valueChanged = value !== prevValueRef.current;
      // The reference side can round to zero while the other side fills a
      // lot. In that case resetting the form only clears the USD draft.
      const usdCleared =
        onBboUsdAmountChange &&
        inputMode === 'usd' &&
        prevBboUsdRef.current &&
        !bboUsdAmount;
      prevBboUsdRef.current = bboUsdAmount;
      if (!valueChanged && !usdCleared) return;

      setTokenAmount(value);
      prevValueRef.current = value;

      if (!value) {
        const preserveRawInputMode = preserveRawInputOnEmptyValueRef.current;
        preserveRawInputOnEmptyValueRef.current = null;

        if (
          !usdCleared &&
          isUserTyping &&
          ((preserveRawInputMode === 'usd' &&
            inputMode === 'usd' &&
            usdAmount) ||
            (preserveRawInputMode === 'margin' &&
              inputMode === 'margin' &&
              marginAmount))
        ) {
          return;
        }

        lastEditRef.current = null;
        setUsdAmount('');
        setMarginAmount('');
        setIsUserTyping(false);
        onDisplayValueChange?.({
          inputMode,
          displayValue: '',
          tokenValue: '',
        });
        return;
      }

      if (!isUserTyping) {
        if (inputMode === 'token') {
          const usdValue = calcUsdFromToken(value);
          if (usdValue) setUsdAmount(usdValue);
          const marginValue = calcMarginFromToken(value);
          if (marginValue) setMarginAmount(marginValue);
        } else if (inputMode === 'usd') {
          const marginValue = calcMarginFromToken(value);
          if (marginValue) setMarginAmount(marginValue);
        } else if (inputMode === 'margin') {
          const usdValue = calcUsdFromToken(value);
          if (usdValue) setUsdAmount(usdValue);
        }
      }
    }, [
      value,
      bboUsdAmount,
      onBboUsdAmountChange,
      inputMode,
      isUserTyping,
      usdAmount,
      marginAmount,
      calcUsdFromToken,
      calcMarginFromToken,
      onDisplayValueChange,
    ]);

    // Effect: Leverage change handling
    useEffect(() => {
      const leverageChanged = prevLeverageRef.current !== leverage;
      if (!leverageChanged) return;
      prevLeverageRef.current = leverage;

      if (inputMode === 'margin' && marginAmount && !isSliderMode) {
        const newTokenValue = calcTokenFromMargin(marginAmount);
        if (newTokenValue && newTokenValue !== tokenAmount) {
          setTokenAmount(newTokenValue);
          onChange(newTokenValue);
          const usdValue = calcUsdFromToken(newTokenValue);
          if (usdValue) setUsdAmount(usdValue);
        }
        return;
      }

      if (tokenAmount) {
        const marginValue = calcMarginFromToken(tokenAmount);
        if (marginValue) setMarginAmount(marginValue);
      }
    }, [
      leverage,
      inputMode,
      marginAmount,
      isSliderMode,
      calcTokenFromMargin,
      calcMarginFromToken,
      tokenAmount,
      calcUsdFromToken,
      onChange,
    ]);

    // Effect: Price change handling + USD/Margin→Token recalculation
    useEffect(() => {
      if (isSliderMode) return;

      if (
        canSkipPerpsSizePriceConversion({
          tokenValue: prevValueRef.current,
          inputMode,
          usdAmount,
          marginAmount,
        })
      ) {
        prevPriceRef.current = referencePrice;
        return;
      }

      const priceChanged = prevPriceRef.current !== referencePrice;
      if (priceChanged) {
        prevPriceRef.current = referencePrice;

        if (inputMode === 'token' && tokenAmount) {
          const usdValue = calcUsdFromToken(tokenAmount);
          if (usdValue) setUsdAmount(usdValue);
          const marginValue = calcMarginFromToken(tokenAmount);
          if (marginValue) setMarginAmount(marginValue);
        } else if (inputMode === 'usd' && usdAmount) {
          const newTokenValue = calcTokenFromUsd(usdAmount);
          if (newTokenValue) {
            setTokenAmount(newTokenValue);
            onChange(newTokenValue);
            const marginValue = calcMarginFromToken(newTokenValue);
            if (marginValue) setMarginAmount(marginValue);
          }
        } else if (inputMode === 'margin' && marginAmount) {
          const newTokenValue = calcTokenFromMargin(marginAmount);
          if (newTokenValue) {
            setTokenAmount(newTokenValue);
            onChange(newTokenValue);
            const usdValue = calcUsdFromToken(newTokenValue);
            if (usdValue) setUsdAmount(usdValue);
          }
        }
        return;
      }

      if (!isUserTyping) {
        if (inputMode === 'usd' && usdAmount) {
          const newTokenValue = calcTokenFromUsd(usdAmount);
          if (newTokenValue && newTokenValue !== tokenAmount) {
            setTokenAmount(newTokenValue);
            onChange(newTokenValue);
          }
        } else if (inputMode === 'margin' && marginAmount) {
          const newTokenValue = calcTokenFromMargin(marginAmount);
          if (newTokenValue && newTokenValue !== tokenAmount) {
            setTokenAmount(newTokenValue);
            onChange(newTokenValue);
          }
        }
      }
    }, [
      isSliderMode,
      inputMode,
      referencePrice,
      tokenAmount,
      usdAmount,
      marginAmount,
      isUserTyping,
      calcUsdFromToken,
      calcTokenFromUsd,
      calcMarginFromToken,
      calcTokenFromMargin,
      onChange,
    ]);

    // Effect: User typing debounce
    useEffect(() => {
      if (!isUserTyping) return;
      const timer = setTimeout(() => setIsUserTyping(false), 500);
      return () => clearTimeout(timer);
    }, [isUserTyping]);

    const applyManualInputValue = useCallback(
      (newValue: string) => {
        setIsUserTyping(true);
        onRequestManualMode?.();
        if (onDisplayValueChange) {
          lastEditRef.current = { unit: inputMode, value: newValue };
        }

        if (inputMode === 'token') {
          setTokenAmount(newValue);
          onDisplayValueChange?.({
            inputMode,
            displayValue: newValue,
            tokenValue: newValue,
          });
          onChange(newValue);
        } else if (inputMode === 'usd') {
          setUsdAmount(newValue);
          const tokenValue = calcTokenFromUsd(newValue);
          preserveRawInputOnEmptyValueRef.current =
            newValue && !tokenValue ? 'usd' : null;
          setTokenAmount(tokenValue);
          onDisplayValueChange?.({
            inputMode,
            displayValue: newValue,
            tokenValue,
          });
          onChange(tokenValue);
        } else {
          setMarginAmount(newValue);
          const tokenValue = calcTokenFromMargin(newValue);
          preserveRawInputOnEmptyValueRef.current =
            newValue && !tokenValue ? 'margin' : null;
          setTokenAmount(tokenValue);
          onDisplayValueChange?.({
            inputMode,
            displayValue: newValue,
            tokenValue,
          });
          onChange(tokenValue);
        }
      },
      [
        inputMode,
        onChange,
        onDisplayValueChange,
        calcTokenFromUsd,
        calcTokenFromMargin,
        onRequestManualMode,
      ],
    );

    const handleInputChange = useCallback(
      (newValue: string) => {
        if (isSliderMode && !replacePercentage) {
          setTokenAmount('');
          onChange('');
          return;
        }
        applyManualInputValue(newValue);
      },
      [applyManualInputValue, isSliderMode, onChange, replacePercentage],
    );

    const getMinimumOrderAction = useCallback(
      (bboPrice?: BigNumber) => {
        if (isDisabled) return undefined;
        const suggestion = getPerpsMinimumOrderSuggestion({
          price: bboPrice ?? priceBN,
          szDecimals,
          minimumNotional: minimumOrderNotional,
          inputMode,
          leverage,
          symbol,
        });
        if (!suggestion) return undefined;
        return {
          testID: MINIMUM_ACTION_TEST_ID,
          amountLabel: suggestion.label,
          label: intl.formatMessage(
            { id: ETranslations.perp_size_least },
            { amount: suggestion.label },
          ),
          onPress: () => {
            // A BBO toast can outlive a unit switch. Fill the active field.
            if (bboPrice && inputMode !== prevInputModeRef.current) {
              const current = minimumOrderActionRef?.current;
              const action = current?.forPrice
                ? current.forPrice(bboPrice)
                : current;
              action?.onPress();
              return;
            }
            applyManualInputValue(suggestion.displayValue);
          },
        };
      },
      [
        applyManualInputValue,
        inputMode,
        intl,
        isDisabled,
        leverage,
        minimumOrderActionRef,
        minimumOrderNotional,
        priceBN,
        symbol,
        szDecimals,
      ],
    );
    const inputAccessoryAction = useMemo(() => {
      const action = getMinimumOrderAction();
      return action && onBboUsdAmountChange && inputMode !== 'margin'
        ? { ...action, forPrice: getMinimumOrderAction }
        : action;
    }, [getMinimumOrderAction, inputMode, onBboUsdAmountChange]);
    const keypadShortcuts = useMemo(
      () =>
        onSliderPercentChange
          ? getSizeKeypadShortcuts({
              intl,
              onMinimum: inputAccessoryAction?.onPress,
              onPercent: sliderDisabled ? undefined : onSliderPercentChange,
            })
          : undefined,
      [inputAccessoryAction, intl, onSliderPercentChange, sliderDisabled],
    );
    useLayoutEffect(() => {
      if (!minimumOrderActionRef) return;
      minimumOrderActionRef.current = inputAccessoryAction;
      return () => {
        if (minimumOrderActionRef.current === inputAccessoryAction) {
          minimumOrderActionRef.current = undefined;
        }
      };
    }, [inputAccessoryAction, minimumOrderActionRef]);

    const convertInputMode = useCallback(
      (mode: ISizeInputUnit, previousMode: ISizeInputUnit) => {
        setIsUserTyping(false);

        // The chart sizes from the displayed amount. Without a conversion,
        // only restore an actual edit in that unit, never an old estimate.
        const edit = lastEditRef.current;
        const draft = edit?.unit === mode ? edit.value : '';
        let tokenValue = tokenAmount;
        if (edit && previousMode !== 'token') {
          tokenValue =
            previousMode === 'usd'
              ? calcTokenFromUsd(usdAmount)
              : calcTokenFromMargin(marginAmount);
        }

        let displayValue = '';
        if (mode === 'usd') {
          displayValue =
            calcUsdFromToken(tokenValue) || (edit ? draft : usdAmount);
          setUsdAmount(displayValue);
          const marginValue = calcMarginFromToken(tokenValue);
          if (marginValue) setMarginAmount(marginValue);
        } else if (mode === 'token') {
          tokenValue = tokenValue || draft;
          displayValue = tokenValue;
          const marginValue = calcMarginFromToken(tokenValue);
          if (marginValue) setMarginAmount(marginValue);
        } else if (mode === 'margin') {
          displayValue =
            calcMarginFromToken(tokenValue) || (edit ? draft : marginAmount);
          setMarginAmount(displayValue);
        }

        if (tokenValue !== tokenAmount) {
          // Preserve the typed draft when a conversion is unavailable.
          prevValueRef.current = tokenValue;
          setTokenAmount(tokenValue);
        }
        onDisplayValueChange?.({
          inputMode: mode,
          displayValue,
          tokenValue,
        });
      },
      [
        tokenAmount,
        usdAmount,
        marginAmount,
        calcUsdFromToken,
        calcMarginFromToken,
        calcTokenFromUsd,
        calcTokenFromMargin,
        onDisplayValueChange,
      ],
    );

    // Chart tickets also receive unit changes from other extension pages.
    useEffect(() => {
      const previousMode = prevInputModeRef.current;
      prevInputModeRef.current = inputMode;
      if (onDisplayValueChange && !isSliderMode && previousMode !== inputMode) {
        convertInputMode(inputMode, previousMode);
      }
    }, [convertInputMode, inputMode, isSliderMode, onDisplayValueChange]);

    const handleModeChange = useCallback(
      (mode: ISizeInputUnit) => {
        if (mode === inputMode) return;
        onRequestManualMode?.();
        setInputMode(mode);
        if (!onDisplayValueChange) convertInputMode(mode, inputMode);
      },
      [
        convertInputMode,
        inputMode,
        onDisplayValueChange,
        onRequestManualMode,
        setInputMode,
      ],
    );

    const validator = useCallback(
      (text: string) => {
        if (isSliderMode && !replacePercentage) return true;
        if (!validateSizeInput(text, inputMode === 'token' ? szDecimals : 2)) {
          return false;
        }

        if ((inputMode === 'usd' || inputMode === 'margin') && text) {
          const [integerPart] = text.split('.');
          if (integerPart && integerPart.length > 12) return false;
        }

        return true;
      },
      [szDecimals, inputMode, isSliderMode, replacePercentage],
    );

    const formatLabel = useMemo(() => {
      if (label) return label;
      if (inputMode === 'margin')
        return intl.formatMessage({
          id: ETranslations.perp_size_input_usd_order_cost,
        });
      return intl.formatMessage({
        id: ETranslations.perp_orderbook_size,
      });
    }, [label, intl, inputMode]);
    const tokenFallbackLabel = useMemo(
      () =>
        intl.formatMessage({
          id: ETranslations.wallet_bulk_send_approval_token_fallback,
        }),
      [intl],
    );

    const customSuffix = useMemo(
      () => (
        <XStack alignItems="center" gap="$2">
          {isMobile ? <Divider vertical h={24} /> : null}
          {isDisabled ? (
            <XStack alignItems="center" gap="$1" userSelect="none">
              <SizableText size="$bodyMdMedium" color="$textSubdued">
                {inputMode === 'token' ? symbol || tokenFallbackLabel : 'USD'}
              </SizableText>
              <Icon
                name="ChevronTriangleDownSmallSolid"
                size="$4"
                color="$iconSubdued"
              />
            </XStack>
          ) : (
            <SizeInputModeSelector
              value={inputMode}
              onChange={handleModeChange}
              tokenSymbol={symbol || ''}
              allowMarginInput={allowMarginInput}
              ifOnDialog={ifOnDialog}
            />
          )}
        </XStack>
      ),
      [
        allowMarginInput,
        handleModeChange,
        ifOnDialog,
        inputMode,
        isDisabled,
        isMobile,
        symbol,
        tokenFallbackLabel,
      ],
    );

    const displayValue = useMemo(() => {
      if (isSliderMode) return sliderDisplay;
      if (inputMode === 'margin') return marginAmount;
      return inputMode === 'token' ? tokenAmount : usdAmount;
    }, [
      isSliderMode,
      sliderDisplay,
      inputMode,
      tokenAmount,
      usdAmount,
      marginAmount,
    ]);

    return (
      <TradingFormInput
        testID={testID}
        value={displayValue}
        onChange={handleInputChange}
        label={formatLabel}
        disabled={isDisabled}
        error={error}
        validator={validator}
        customSuffix={customSuffix}
        showAddOnsWhenDisabled
        onFocus={onRequestManualMode}
        isMobile={isMobile}
        keyboardType="decimal-pad"
        placeholder={
          isMobile
            ? intl.formatMessage({
                id: ETranslations.perp_trade_amount_place_holder,
              })
            : '0.0'
        }
        ifOnDialog={ifOnDialog}
        keypadShortcuts={keypadShortcuts}
        replaceOnKeyPress={replacePercentage}
        inputAccessoryAction={inputAccessoryAction}
        inputRef={inputRef}
      />
    );
  },
);

SizeInput.displayName = 'SizeInput';
