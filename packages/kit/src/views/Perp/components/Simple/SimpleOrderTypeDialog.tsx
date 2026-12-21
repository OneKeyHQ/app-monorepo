import { useState } from 'react';

import BigNumber from 'bignumber.js';
import { useIntl } from 'react-intl';
import { useWindowDimensions } from 'react-native';

import {
  Button,
  Dialog,
  Input,
  SizableText,
  XStack,
  YStack,
  useIsTabletWindow,
} from '@onekeyhq/components';
import {
  formatAmountInput,
  getAmountInputProps,
} from '@onekeyhq/components/src/forms/AutoSizeInput/amountEditor';
import { AmountKeypadKeys } from '@onekeyhq/kit/src/components/AmountKeypad';
import { AMOUNT_KEYPAD_INPUT_PROPS } from '@onekeyhq/kit/src/components/AmountKeypad/amountKeypadRules';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import platformEnv from '@onekeyhq/shared/src/platformEnv';
import { formatHlPrice } from '@onekeyhq/shared/src/utils/perpsUtils';

import { useTradingPrice } from '../../hooks/useTradingPrice';
import { PerpsProviderMirror } from '../../PerpsProviderMirror';
import {
  applySimpleAmountKey,
  getSimpleLimitPricePreset,
} from '../../utils/simpleTrading';

import type { IntlShape } from 'react-intl';
import type { TextInputSelectionChangeEvent } from 'react-native';

export type ISimpleOrderType = { type: 'market' | 'limit'; price: string };

// Below this a tablet in landscape has no room for the full-height keys: their
// last row would start out behind the dialog's buttons.
const TABLET_FULL_KEYS_MIN_WINDOW_HEIGHT = 820;

type IProps = {
  value: ISimpleOrderType;
  side: 'long' | 'short';
  coin: string;
  szDecimals: number;
  onConfirm: (value: ISimpleOrderType) => void;
};

function OrderTypeContent({
  value,
  side,
  coin,
  szDecimals,
  onConfirm,
}: IProps) {
  const intl = useIntl();
  const { height: windowHeight } = useWindowDimensions();
  const isTabletWindow = useIsTabletWindow();
  const keySize =
    isTabletWindow && windowHeight < TABLET_FULL_KEYS_MIN_WINDOW_HEIGHT
      ? 'compact'
      : 'default';
  const { midPrice = '' } = useTradingPrice({ perpCoin: coin });
  const [type, setType] = useState(value.type);
  const [edit, setEdit] = useState(() => {
    const price = value.type === 'limit' ? value.price : '';
    return { price, selection: { start: 0, end: price.length } };
  });
  const { price, selection } = edit;
  const pricePlaceholder = `${intl.formatMessage({ id: ETranslations.perp_orderbook_price })} (USD)`;
  const normalizedPrice = formatHlPrice(price, szDecimals);
  const validPrice =
    Boolean(normalizedPrice) && new BigNumber(normalizedPrice).eq(price);
  const showPriceError = Boolean(price && !validPrice);
  const updatePrice = (next: string) => {
    if (/^\d*\.?\d*$/.test(next)) {
      setEdit((prev) => ({ ...prev, price: next }));
    }
  };
  const replacePrice = (next: string) => {
    setEdit({
      price: next,
      selection: { start: next.length, end: next.length },
    });
  };
  const pressPriceKey = (key: string) => {
    setEdit((prev) => {
      const { start, end } = prev.selection;
      const before = prev.price.slice(0, start);
      const after = prev.price.slice(end);
      if (key === '.' && (before.includes('.') || after.includes('.')))
        return prev;
      const prefix =
        key === 'backspace' && start !== end
          ? before
          : applySimpleAmountKey(before, key);
      return {
        price: prefix + after,
        selection: { start: prefix.length, end: prefix.length },
      };
    });
  };
  const confirm = (action?: { preventClose: () => void }) => {
    if (type === 'limit' && !validPrice) {
      action?.preventClose();
      return;
    }
    onConfirm({ type, price: normalizedPrice });
  };
  return (
    <YStack gap="$4">
      {(['market', 'limit'] as const).map((option) => (
        <YStack
          key={option}
          p="$4"
          gap="$2"
          borderRadius="$3"
          borderWidth="$px"
          borderColor={type === option ? '$borderActive' : '$borderSubdued'}
        >
          <YStack
            testID={`perps-simple-order-type-${option}`}
            gap="$1"
            accessibilityRole="radio"
            accessibilityState={{ checked: type === option }}
            onPress={() => setType(option)}
          >
            <SizableText size="$headingMd" fontWeight="600">
              {intl.formatMessage({
                id:
                  option === 'market'
                    ? ETranslations.perp_position_market
                    : ETranslations.perp_position_limit,
              })}
            </SizableText>
            <SizableText size="$bodySm" color="$textSubdued">
              {intl.formatMessage({
                id:
                  option === 'market'
                    ? ETranslations.perp_order_type_market_desc__desc
                    : ETranslations.perp_order_type_limit_desc__desc,
              })}
            </SizableText>
          </YStack>
          {option === 'limit' && type === 'limit' ? (
            <YStack gap="$2">
              <Input
                testID="perps-simple-limit-price"
                size="large"
                {...getAmountInputProps(price, updatePrice)}
                placeholder={pricePlaceholder}
                accessibilityLabel={intl.formatMessage(
                  {
                    id: ETranslations.perp_simple_limit_price_accessibility__desc,
                  },
                  { price: formatAmountInput(price) || '--' },
                )}
                {...(platformEnv.isNative && {
                  containerProps: {
                    bg: '$bgSubdued',
                    borderRadius: '$3',
                    borderWidth: 0,
                  },
                  h: 40,
                  pl: '$3',
                  pr: '$3',
                  py: '$2',
                  fontWeight: '400',
                  adjustsFontSizeToFit: true,
                  autoFocus: true,
                  autoScrollToTop: false,
                  keyboardType: 'decimal-pad' as const,
                  // The keys below type the price.
                  ...AMOUNT_KEYPAD_INPUT_PROPS,
                  selectTextOnFocus: true,
                  selection,
                  onSelectionChange: ({
                    nativeEvent,
                  }: TextInputSelectionChangeEvent) => {
                    const next = nativeEvent.selection;
                    setEdit((prev) =>
                      prev.selection.start === next.start &&
                      prev.selection.end === next.end
                        ? prev
                        : { ...prev, selection: next },
                    );
                  },
                })}
              />
              {platformEnv.isNativeAndroid || showPriceError ? (
                <SizableText
                  size="$bodySm"
                  color="$textCritical"
                  opacity={showPriceError ? 1 : 0}
                  aria-hidden={!showPriceError}
                >
                  {intl.formatMessage({
                    id: ETranslations.perp_simple_invalid_limit_price__msg,
                  })}
                </SizableText>
              ) : null}
            </YStack>
          ) : null}
        </YStack>
      ))}
      {type === 'limit' ? (
        <YStack gap="$2">
          <XStack gap="$2">
            {([0, 1, 2, 3] as const).map((percent) => {
              const preset = getSimpleLimitPricePreset(
                midPrice,
                szDecimals,
                percent,
                side,
              );
              return (
                <Button
                  key={percent}
                  testID={`perps-simple-price-preset-${percent}`}
                  flex={1}
                  size="small"
                  px="$1"
                  textAlign="center"
                  minHeight={40}
                  disabled={!preset}
                  onPress={() => {
                    if (preset) replacePrice(preset);
                  }}
                >
                  {percent === 0
                    ? intl.formatMessage({
                        id: ETranslations.perp_limit_mid_price_short__title,
                      })
                    : `${side === 'short' ? '+' : '-'}${percent}%`}
                </Button>
              );
            })}
          </XStack>
          {platformEnv.isNative ? (
            <YStack mt="$2">
              <AmountKeypadKeys
                testID="perps-limit-price-keypad"
                size={keySize}
                hasDecimal={(
                  edit.price.slice(0, edit.selection.start) +
                  edit.price.slice(edit.selection.end)
                ).includes('.')}
                isEmpty={!edit.price}
                onKeyPress={pressPriceKey}
                onClear={() => replacePrice('')}
              />
            </YStack>
          ) : null}
        </YStack>
      ) : null}
      <Dialog.Footer
        cancelButtonProps={{
          testID: 'perps-simple-order-type-cancel',
          size: 'large',
        }}
        confirmButtonProps={{
          testID: 'perps-simple-order-type-confirm',
          size: 'large',
          disabled: type === 'limit' && !validPrice,
        }}
        onConfirm={confirm}
      />
    </YStack>
  );
}

export function showSimpleOrderTypeDialog(
  props: IProps,
  intl: IntlShape,
  onClose?: () => void,
) {
  return Dialog.show({
    onClose,
    title: intl.formatMessage({
      id: ETranslations.perp_trade_order_type,
    }),
    boundedSheetLayout: true,
    fixedHeaderFooterHeight: 'auto',
    sheetDragArea: 'header',
    renderContent: (
      <PerpsProviderMirror>
        <OrderTypeContent {...props} />
      </PerpsProviderMirror>
    ),
  });
}
