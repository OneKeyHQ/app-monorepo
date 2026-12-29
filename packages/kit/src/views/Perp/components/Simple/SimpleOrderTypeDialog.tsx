import { useState } from 'react';

import BigNumber from 'bignumber.js';
import { useIntl } from 'react-intl';
import { useWindowDimensions } from 'react-native';

import {
  AutoSizeInput,
  Button,
  Dialog,
  Input,
  SizableText,
  XStack,
  YStack,
  useIsTabletWindow,
} from '@onekeyhq/components';
import { formatAmountInput } from '@onekeyhq/components/src/forms/AutoSizeInput/amountEditor';
import { useAmountEditor } from '@onekeyhq/components/src/forms/AutoSizeInput/useAmountEditor';
import { AmountKeypadKeys } from '@onekeyhq/kit/src/components/AmountKeypad';
import type { IAmountKeypadKey } from '@onekeyhq/kit/src/components/AmountKeypad/amountKeypadRules';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import platformEnv from '@onekeyhq/shared/src/platformEnv';
import { formatHlPrice } from '@onekeyhq/shared/src/utils/perpsUtils';

import { useTradingPrice } from '../../hooks/useTradingPrice';
import { PerpsProviderMirror } from '../../PerpsProviderMirror';
import { getSimpleLimitPricePreset } from '../../utils/simpleTrading';

import type { IntlShape } from 'react-intl';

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
  const [price, setPrice] = useState(value.type === 'limit' ? value.price : '');
  const editor = useAmountEditor(price, { selectAll: true });
  const pricePlaceholder = `${intl.formatMessage({ id: ETranslations.perp_orderbook_price })} (USD)`;
  const normalizedPrice = formatHlPrice(price, szDecimals);
  const validPrice =
    Boolean(normalizedPrice) && new BigNumber(normalizedPrice).eq(price);
  const showPriceError = Boolean(price && !validPrice);
  const updatePrice = (next: string) => {
    if (/^\d*\.?\d*$/.test(next)) setPrice(next);
  };
  const replacePrice = (next: string) => {
    editor.reset();
    setPrice(next);
  };
  const pressPriceKey = (key: IAmountKeypadKey) => {
    editor.applyKey(price, key, {
      accept: (next) => {
        setPrice(next);
        return true;
      },
    });
  };
  const priceProps = {
    testID: 'perps-simple-limit-price',
    value: price,
    onChangeText: updatePrice,
    placeholder: pricePlaceholder,
    accessibilityLabel: intl.formatMessage(
      { id: ETranslations.perp_simple_limit_price_accessibility__desc },
      {
        price:
          (platformEnv.isNative ? formatAmountInput(price) : price) || '--',
      },
    ),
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
              {platformEnv.isNative ? (
                <YStack bg="$bgSubdued" borderRadius="$3" px="$3">
                  <AutoSizeInput
                    {...priceProps}
                    editor={editor}
                    autoSize={false}
                    animated={false}
                    autoFocus
                    height={40}
                    fontSize={16}
                    fontWeight="400"
                  />
                </YStack>
              ) : (
                <Input
                  size="large"
                  {...priceProps}
                  testID={priceProps.testID}
                />
              )}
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
                hasDecimal={price.includes('.') && !editor.decimalSelected}
                isEmpty={!price}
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
