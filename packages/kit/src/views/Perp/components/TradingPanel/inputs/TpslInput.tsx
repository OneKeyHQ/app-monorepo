import { memo, useCallback, useEffect, useId, useMemo, useState } from 'react';
import type { ComponentProps } from 'react';

import { BigNumber } from 'bignumber.js';
import { useIntl } from 'react-intl';
import { InputAccessoryView } from 'react-native';

import {
  Button,
  Input,
  SizableText,
  XStack,
  YStack,
  getFontSize,
  useMedia,
} from '@onekeyhq/components';
import { getAmountInputProps } from '@onekeyhq/components/src/forms/AutoSizeInput/amountEditor';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import platformEnv from '@onekeyhq/shared/src/platformEnv';
import {
  calculateProfitLoss,
  formatPercentage,
  formatPriceToSignificantDigits,
  snapHlPriceToGrid,
  validatePriceInput,
} from '@onekeyhq/shared/src/utils/perpsUtils';

import { InputAccessoryDoneButton } from './TradingFormInput';
import { useTradingKeypadField } from './tradingKeypad';

const TpslInputWithDone = ({
  percentKind,
  onChangeText,
  ...inputProps
}: Omit<ComponentProps<typeof Input>, 'onChangeText'> & {
  percentKind?: 'tp' | 'sl';
  onChangeText?: (text: string) => boolean | void;
}) => {
  const accessoryId = useId();
  const { value = '' } = inputProps;
  // A manually entered trigger can imply a loss on TP or a gain on SL.
  // Keep the trigger, but don't display that return under the opposite sign.
  const keypadValue = percentKind && value.startsWith('-') ? '' : value;
  const handleKeypadChange = (text: string) => {
    // A pasted sign must match the field. The form takes the magnitude.
    if (percentKind && /^[+-]/.test(text)) {
      const sign = percentKind === 'tp' ? '+' : '-';
      if (text[0] !== sign || !/^[+-][0-9.]/.test(text)) return false;
      return onChangeText?.(text.slice(1));
    }
    return onChangeText?.(text);
  };
  const keypad = useTradingKeypadField({
    id: accessoryId,
    enabled: !inputProps.disabled,
    value: keypadValue,
    onChange: handleKeypadChange,
    showDecimal: true,
  });
  const changeText = (next: string) => {
    if (keypad) handleKeypadChange(next);
    else onChangeText?.(next);
  };
  const displayValue = keypad ? keypadValue : value;
  const textProps = percentKind
    ? { value: displayValue, onChangeText: changeText }
    : getAmountInputProps(displayValue, changeText);
  const showAccessory = platformEnv.isNativeIOS && !keypad;
  return (
    <>
      <Input
        {...inputProps}
        {...keypad}
        {...textProps}
        onFocus={(event) => {
          keypad?.onFocus(event);
          inputProps.onFocus?.(event);
        }}
        onBlur={(event) => {
          keypad?.onBlur();
          inputProps.onBlur?.(event);
        }}
        inputAccessoryViewID={showAccessory ? accessoryId : undefined}
        testID="perp-tpsl-input-with-done-input"
      />
      {showAccessory ? (
        <InputAccessoryView nativeID={accessoryId}>
          <InputAccessoryDoneButton />
        </InputAccessoryView>
      ) : null}
    </>
  );
};

interface ITpslInputProps {
  price: string;
  side: 'long' | 'short';
  szDecimals: number;
  leverage?: number;
  tpsl: {
    tpPrice: string;
    slPrice: string;
  };
  onChange: (data: { tpPrice: string; slPrice: string }) => void;
  disabled?: boolean;
  ifOnDialog?: boolean;
  hiddenTp?: boolean;
  hiddenSl?: boolean;
  tpError?: string;
  slError?: string;
  isMobile?: boolean;
  // Optional props for profit/loss calculation
  amount?: string | number;
}

function RoePresetButtons({
  isTP,
  disabled,
  onChange,
}: {
  isTP: boolean;
  disabled: boolean;
  onChange: (percent: string) => void;
}) {
  const { gtMd } = useMedia();
  return (
    <XStack gap="$2">
      {['5', '10', '25', '50'].map((percent) => (
        <Button
          key={percent}
          testID={`perp-${isTP ? 'tp' : 'sl'}-roe-${percent}`}
          flex={1}
          size="small"
          minHeight={platformEnv.isNative || !gtMd ? '$10' : undefined}
          disabled={disabled}
          onPress={() => onChange(percent)}
        >
          {`${isTP ? '+' : '-'}${percent}%`}
        </Button>
      ))}
    </XStack>
  );
}

export const TpslInput = memo(
  ({
    price,
    side,
    szDecimals,
    leverage = 1,
    tpsl,
    onChange,
    disabled = false,
    ifOnDialog = false,
    hiddenTp = false,
    hiddenSl = false,
    tpError,
    slError,
    isMobile = false,
    amount,
  }: ITpslInputProps) => {
    const { gtMd } = useMedia();
    const isMobileDialog = ifOnDialog && (platformEnv.isNative || !gtMd);
    const feedbackTextSize = isMobileDialog ? '$bodyMd' : '$bodySm';
    const feedbackMinHeight = isMobileDialog ? '$5' : '$4';
    const [focusedField, setFocusedField] = useState<
      'tpPrice' | 'tpPercent' | 'slPrice' | 'slPercent' | undefined
    >();
    const unfocusedBorderColor = ifOnDialog ? '$transparent' : undefined;
    const referencePrice = useMemo(() => {
      return new BigNumber(price || 0);
    }, [price]);

    // Calculate expected profit for TP
    const expectedProfit = useMemo(() => {
      if (!tpsl.tpPrice || !amount || !price) return null;

      return calculateProfitLoss({
        entryPrice: price,
        exitPrice: tpsl.tpPrice,
        amount,
        side,
        formatOptions: {
          currency: '$',
          decimals: 2,
          showSign: false,
        },
      });
    }, [tpsl.tpPrice, amount, price, side]);

    // Calculate expected loss for SL
    const expectedLoss = useMemo(() => {
      if (!tpsl.slPrice || !amount || !price) return null;

      return calculateProfitLoss({
        entryPrice: price,
        exitPrice: tpsl.slPrice,
        amount,
        side,
        formatOptions: {
          currency: '$',
          decimals: 2,
          showSign: false,
        },
      });
    }, [tpsl.slPrice, amount, price, side]);

    const calculatePercent = useCallback(
      (priceValue: string, isTP: boolean) => {
        if (!priceValue || referencePrice.isZero()) return '';
        const priceNum = new BigNumber(priceValue);
        const diff =
          (side === 'long') === isTP
            ? priceNum.minus(referencePrice)
            : referencePrice.minus(priceNum);
        return formatPercentage(
          diff
            .dividedBy(referencePrice)
            .multipliedBy(leverage)
            .multipliedBy(100)
            .toNumber(),
        );
      },
      [referencePrice, side, leverage],
    );
    const [internalState, setInternalState] = useState({
      tpTriggerPx: tpsl.tpPrice,
      tpGainPercent: calculatePercent(tpsl.tpPrice, true),
      slTriggerPx: tpsl.slPrice,
      slLossPercent: calculatePercent(tpsl.slPrice, false),
    });

    const calculatePrice = useCallback(
      (percent: string, isTP: boolean) => {
        if (!percent || referencePrice.isZero()) return '';
        const percentNum = new BigNumber(percent);
        // Adjust percentage by leverage: actual price change is percentage / leverage
        const adjustedPercent = percentNum.dividedBy(leverage);
        const multiplier =
          (side === 'long') === isTP
            ? new BigNumber(100).plus(adjustedPercent)
            : new BigNumber(100).minus(adjustedPercent);
        const rawPrice = referencePrice.multipliedBy(multiplier).dividedBy(100);
        // Snap to the nearest valid price so the typed percentage survives the
        // round-trip instead of always truncating toward zero.
        const snappedPrice =
          snapHlPriceToGrid(rawPrice, 'nearest', szDecimals) ?? rawPrice;
        return formatPriceToSignificantDigits(snappedPrice, szDecimals);
      },
      [referencePrice, side, szDecimals, leverage],
    );

    useEffect(() => {
      setInternalState((prev) => {
        const shouldUpdateTp = prev.tpTriggerPx !== tpsl.tpPrice;
        const shouldUpdateSl = prev.slTriggerPx !== tpsl.slPrice;

        if (!shouldUpdateTp && !shouldUpdateSl) {
          return prev;
        }

        return {
          tpTriggerPx: tpsl.tpPrice,
          slTriggerPx: tpsl.slPrice,
          tpGainPercent: shouldUpdateTp
            ? calculatePercent(tpsl.tpPrice, true)
            : prev.tpGainPercent,
          slLossPercent: shouldUpdateSl
            ? calculatePercent(tpsl.slPrice, false)
            : prev.slLossPercent,
        };
      });
    }, [tpsl.tpPrice, tpsl.slPrice, calculatePercent]);

    const handleTpPriceChange = useCallback(
      (value: string) => {
        if (value === '-') return false;
        const _value = value.replace(/。/g, '.');
        if (!validatePriceInput(_value, szDecimals)) return false;
        const percent = calculatePercent(_value, true);
        setInternalState((prev) => ({
          ...prev,
          tpTriggerPx: _value,
          tpGainPercent: percent,
        }));
        onChange({
          tpPrice: _value,
          slPrice: internalState.slTriggerPx,
        });
      },
      [calculatePercent, onChange, internalState.slTriggerPx, szDecimals],
    );

    const isValidPercent = useCallback(
      (value: string) => value === '' || /^-?(\d+\.?\d*|\d*\.\d+)$/.test(value),
      [],
    );

    const canCalculate = useCallback(
      (value: string) =>
        value !== '' && value !== '-' && !Number.isNaN(Number(value)),
      [],
    );

    const handleTpPercentChange = useCallback(
      (value: string) => {
        if (!isValidPercent(value)) return false;
        const calculatedPrice = canCalculate(value)
          ? calculatePrice(value, true)
          : '';
        setInternalState((prev) => ({
          ...prev,
          tpTriggerPx: calculatedPrice,
          tpGainPercent: value,
        }));
        onChange({
          tpPrice: calculatedPrice,
          slPrice: internalState.slTriggerPx,
        });
      },
      [
        calculatePrice,
        onChange,
        internalState.slTriggerPx,
        isValidPercent,
        canCalculate,
      ],
    );

    const handleSlPriceChange = useCallback(
      (value: string) => {
        if (value === '-') return false;
        const _value = value.replace(/。/g, '.');
        if (!validatePriceInput(_value, szDecimals)) return false;
        const percent = calculatePercent(_value, false);
        setInternalState((prev) => ({
          ...prev,
          slTriggerPx: _value,
          slLossPercent: percent,
        }));
        onChange({
          tpPrice: internalState.tpTriggerPx,
          slPrice: _value,
        });
      },
      [calculatePercent, onChange, internalState.tpTriggerPx, szDecimals],
    );

    const handleSlPercentChange = useCallback(
      (value: string) => {
        if (!isValidPercent(value)) return false;
        const calculatedPrice = canCalculate(value)
          ? calculatePrice(value, false)
          : '';
        setInternalState((prev) => ({
          ...prev,
          slTriggerPx: calculatedPrice,
          slLossPercent: value,
        }));
        onChange({
          tpPrice: internalState.tpTriggerPx,
          slPrice: calculatedPrice,
        });
      },
      [
        calculatePrice,
        onChange,
        internalState.tpTriggerPx,
        isValidPercent,
        canCalculate,
      ],
    );
    const intl = useIntl();
    const tpLossHint =
      ifOnDialog && !tpError && expectedProfit?.startsWith('-')
        ? intl.formatMessage({
            id:
              side === 'long'
                ? ETranslations.perps_tp_long_loss__desc
                : ETranslations.perps_tp_short_loss__desc,
          })
        : undefined;
    const tpFeedbackColor = tpLossHint ? '$textCaution' : '$textSubdued';
    if (isMobile) {
      return (
        <YStack gap="$3">
          {hiddenTp ? null : (
            <YStack gap="$2">
              <TpslInputWithDone
                h={32}
                placeholder={intl.formatMessage({
                  id: ETranslations.perp_trade_tp_price,
                })}
                value={internalState.tpTriggerPx}
                onChangeText={handleTpPriceChange}
                onFocus={() => setFocusedField('tpPrice')}
                onBlur={() => setFocusedField(undefined)}
                disabled={disabled}
                keyboardType="decimal-pad"
                fontSize={getFontSize('$bodyMd')}
                size="small"
                containerProps={{
                  borderWidth: ifOnDialog ? '$px' : 0,
                  borderColor:
                    ifOnDialog && focusedField === 'tpPrice' && !disabled
                      ? '$border'
                      : unfocusedBorderColor,
                  bg: ifOnDialog ? '$bgStrong' : '$bgSubdued',
                  borderRadius: ifOnDialog ? '$3' : '$2',
                }}
                InputComponentStyle={{
                  px: '$3',
                }}
                addOns={[
                  {
                    renderContent: (
                      <XStack
                        alignItems="center"
                        justifyContent="center"
                        pr="$3"
                      >
                        <SizableText size="$bodyMd" color="$textSubdued">
                          USD
                        </SizableText>
                      </XStack>
                    ),
                  },
                ]}
              />
              {!hiddenTp && expectedProfit ? (
                <XStack
                  justifyContent="flex-start"
                  alignItems="baseline"
                  gap="$2"
                  pr="$0.5"
                >
                  <SizableText
                    size="$bodySm"
                    flexShrink={tpLossHint ? 0 : 1}
                    color={
                      !expectedProfit.startsWith('-')
                        ? '$green11'
                        : tpFeedbackColor
                    }
                  >
                    <SizableText size="$bodySm" color={tpFeedbackColor}>
                      {intl.formatMessage({
                        id: ETranslations.perp_tp_sl_profit,
                      })}
                      {': '}
                    </SizableText>
                    {expectedProfit}
                  </SizableText>
                  {tpLossHint ? (
                    <SizableText
                      size="$bodySm"
                      color="$textCaution"
                      flexShrink={1}
                    >
                      {tpLossHint}
                    </SizableText>
                  ) : null}
                </XStack>
              ) : null}
            </YStack>
          )}
          {hiddenSl ? null : (
            <YStack gap="$2">
              <TpslInputWithDone
                h={32}
                placeholder={intl.formatMessage({
                  id: ETranslations.perp_trade_sl_price,
                })}
                value={internalState.slTriggerPx}
                onChangeText={handleSlPriceChange}
                onFocus={() => setFocusedField('slPrice')}
                onBlur={() => setFocusedField(undefined)}
                disabled={disabled}
                keyboardType="decimal-pad"
                fontSize={getFontSize('$bodyMd')}
                size="small"
                containerProps={{
                  borderWidth: ifOnDialog ? '$px' : 0,
                  borderColor:
                    ifOnDialog && focusedField === 'slPrice' && !disabled
                      ? '$border'
                      : unfocusedBorderColor,
                  bg: ifOnDialog ? '$bgStrong' : '$bgSubdued',
                  borderRadius: ifOnDialog ? '$3' : '$2',
                }}
                InputComponentStyle={{
                  px: '$3',
                }}
                addOns={[
                  {
                    renderContent: (
                      <XStack
                        alignItems="center"
                        justifyContent="center"
                        pr="$3"
                      >
                        <SizableText size="$bodyMd" color="$textSubdued">
                          USD
                        </SizableText>
                      </XStack>
                    ),
                  },
                ]}
              />
              <XStack justifyContent="flex-start" pr="$0.5">
                <SizableText
                  size="$bodySm"
                  color={
                    expectedLoss && expectedLoss.startsWith('-')
                      ? '$red11'
                      : '$textSubdued'
                  }
                >
                  <SizableText size="$bodySm" color="$textSubdued">
                    {intl.formatMessage({
                      id: ETranslations.perp_tp_sl_loss,
                    })}
                    {': '}
                  </SizableText>
                  {expectedLoss || '$0.00'}
                </SizableText>
              </XStack>
            </YStack>
          )}
        </YStack>
      );
    }
    return (
      <YStack gap="$3">
        {hiddenTp ? null : (
          <XStack gap="$3">
            <YStack
              flex={1}
              hoverStyle={
                ifOnDialog
                  ? undefined
                  : {
                      outlineWidth: '$px',
                      outlineColor: '$borderHover',
                      outlineStyle: 'solid',
                    }
              }
              borderWidth={ifOnDialog || tpError ? '$px' : 0}
              borderColor={
                (tpError && '$borderCritical') ||
                (ifOnDialog && focusedField === 'tpPrice' && !disabled
                  ? '$border'
                  : unfocusedBorderColor)
              }
              bg={ifOnDialog ? '$bgStrong' : '$bgSubdued'}
              borderRadius={ifOnDialog ? '$3' : '$2'}
            >
              <TpslInputWithDone
                h={40}
                placeholder={intl.formatMessage({
                  id: ETranslations.perp_trade_tp_price,
                })}
                value={internalState.tpTriggerPx}
                onChangeText={handleTpPriceChange}
                onFocus={() => setFocusedField('tpPrice')}
                onBlur={() => setFocusedField(undefined)}
                disabled={disabled}
                keyboardType="decimal-pad"
                size="small"
                containerProps={{
                  borderRadius: ifOnDialog ? '$3' : '$2',
                  bg: 'transparent',
                  borderWidth: 0,
                }}
              />
            </YStack>

            <YStack
              width={120}
              hoverStyle={
                ifOnDialog
                  ? undefined
                  : {
                      outlineWidth: '$px',
                      outlineColor: '$borderHover',
                      outlineStyle: 'solid',
                    }
              }
              borderWidth={ifOnDialog || tpError ? '$px' : 0}
              borderColor={
                (tpError && '$borderCritical') ||
                (ifOnDialog && focusedField === 'tpPercent' && !disabled
                  ? '$border'
                  : unfocusedBorderColor)
              }
              bg={ifOnDialog ? '$bgStrong' : '$bgSubdued'}
              borderRadius={ifOnDialog ? '$3' : '$2'}
            >
              <TpslInputWithDone
                h={40}
                placeholder={intl.formatMessage({
                  id: ETranslations.perp_trade_tp_price_gain,
                })}
                percentKind="tp"
                value={internalState.tpGainPercent}
                onChangeText={handleTpPercentChange}
                onFocus={() => setFocusedField('tpPercent')}
                onBlur={() => setFocusedField(undefined)}
                disabled={disabled}
                keyboardType="decimal-pad"
                size="small"
                textAlign="right"
                leftIconName="PlusSmallOutline"
                containerProps={{
                  borderRadius: ifOnDialog ? '$3' : '$2',
                  bg: 'transparent',
                  borderWidth: 0,
                }}
                addOns={[
                  {
                    renderContent: (
                      <XStack
                        alignItems="center"
                        justifyContent="center"
                        pr="$2"
                      >
                        <SizableText size="$bodyMd" color="$textSubdued">
                          %
                        </SizableText>
                      </XStack>
                    ),
                  },
                ]}
              />
            </YStack>
          </XStack>
        )}
        {hiddenTp ? null : (
          <RoePresetButtons
            isTP
            disabled={disabled || !referencePrice.gt(0)}
            onChange={handleTpPercentChange}
          />
        )}
        {!hiddenTp && (ifOnDialog || expectedProfit || tpError) ? (
          <XStack
            justifyContent="flex-start"
            alignItems="baseline"
            flexWrap="wrap"
            columnGap="$2"
            minHeight={ifOnDialog ? feedbackMinHeight : undefined}
            pr="$0.5"
          >
            {!tpError ? (
              <SizableText
                size={feedbackTextSize}
                flexShrink={1}
                color={
                  expectedProfit && !expectedProfit.startsWith('-')
                    ? '$green11'
                    : tpFeedbackColor
                }
              >
                <SizableText size={feedbackTextSize} color={tpFeedbackColor}>
                  {intl.formatMessage({
                    id: ETranslations.perp_tp_sl_profit,
                  })}
                  {': '}
                </SizableText>
                {expectedProfit ?? '--'}
              </SizableText>
            ) : null}
            {tpLossHint ? (
              <SizableText
                size={feedbackTextSize}
                color="$textCaution"
                flexShrink={1}
              >
                {tpLossHint}
              </SizableText>
            ) : null}
            {tpError ? (
              <SizableText
                size={feedbackTextSize}
                color="$textCritical"
                maxWidth="100%"
                flexShrink={1}
              >
                {tpError}
              </SizableText>
            ) : null}
          </XStack>
        ) : null}
        {hiddenSl ? null : (
          <XStack gap="$2">
            <YStack
              flex={1}
              hoverStyle={
                ifOnDialog
                  ? undefined
                  : {
                      outlineWidth: '$px',
                      outlineColor: '$borderHover',
                      outlineStyle: 'solid',
                    }
              }
              borderWidth={ifOnDialog || slError ? '$px' : 0}
              borderColor={
                (slError && '$borderCritical') ||
                (ifOnDialog && focusedField === 'slPrice' && !disabled
                  ? '$border'
                  : unfocusedBorderColor)
              }
              bg={ifOnDialog ? '$bgStrong' : '$bgSubdued'}
              borderRadius={ifOnDialog ? '$3' : '$2'}
            >
              <TpslInputWithDone
                h={40}
                placeholder={intl.formatMessage({
                  id: ETranslations.perp_trade_sl_price,
                })}
                value={internalState.slTriggerPx}
                onChangeText={handleSlPriceChange}
                onFocus={() => setFocusedField('slPrice')}
                onBlur={() => setFocusedField(undefined)}
                disabled={disabled}
                keyboardType="decimal-pad"
                size="small"
                containerProps={{
                  borderRadius: ifOnDialog ? '$3' : '$2',
                  bg: 'transparent',
                  borderWidth: 0,
                }}
              />
            </YStack>
            <YStack
              width={120}
              hoverStyle={
                ifOnDialog
                  ? undefined
                  : {
                      outlineWidth: '$px',
                      outlineColor: '$borderHover',
                      outlineStyle: 'solid',
                    }
              }
              borderRadius={ifOnDialog ? '$3' : '$2'}
              borderWidth={ifOnDialog || slError ? '$px' : 0}
              borderColor={
                (slError && '$borderCritical') ||
                (ifOnDialog && focusedField === 'slPercent' && !disabled
                  ? '$border'
                  : unfocusedBorderColor)
              }
              bg={ifOnDialog ? '$bgStrong' : '$bgSubdued'}
            >
              <TpslInputWithDone
                h={40}
                placeholder={intl.formatMessage({
                  id: ETranslations.perp_trade_sl_price_loss,
                })}
                textAlign="right"
                leftIconName="MinusSmallOutline"
                percentKind="sl"
                value={internalState.slLossPercent}
                onChangeText={handleSlPercentChange}
                onFocus={() => setFocusedField('slPercent')}
                onBlur={() => setFocusedField(undefined)}
                disabled={disabled}
                keyboardType="decimal-pad"
                size="small"
                containerProps={{
                  borderRadius: ifOnDialog ? '$3' : '$2',
                  bg: 'transparent',
                  borderWidth: 0,
                }}
                addOns={[
                  {
                    renderContent: (
                      <XStack
                        alignItems="center"
                        justifyContent="center"
                        pr="$2"
                      >
                        <SizableText size="$bodyMd" color="$textSubdued">
                          %
                        </SizableText>
                      </XStack>
                    ),
                  },
                ]}
              />
            </YStack>
          </XStack>
        )}
        {hiddenSl ? null : (
          <RoePresetButtons
            isTP={false}
            disabled={disabled || !referencePrice.gt(0)}
            onChange={handleSlPercentChange}
          />
        )}
        {!hiddenSl && (ifOnDialog || expectedLoss || slError) ? (
          <XStack
            justifyContent="flex-start"
            minHeight={ifOnDialog ? feedbackMinHeight : undefined}
            pr="$0.5"
          >
            {!slError ? (
              <SizableText
                size={feedbackTextSize}
                color={
                  expectedLoss?.startsWith('-') ? '$red11' : '$textSubdued'
                }
              >
                <SizableText size={feedbackTextSize} color="$textSubdued">
                  {intl.formatMessage({
                    id: ETranslations.perp_tp_sl_loss,
                  })}
                  {': '}
                </SizableText>

                {expectedLoss ?? '--'}
              </SizableText>
            ) : null}
            {slError ? (
              <SizableText
                size={feedbackTextSize}
                color="$textCritical"
                maxWidth="100%"
                flexShrink={1}
              >
                {slError}
              </SizableText>
            ) : null}
          </XStack>
        ) : null}
      </YStack>
    );
  },
);

TpslInput.displayName = 'TpslInput';
