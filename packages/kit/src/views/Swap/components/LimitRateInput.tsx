import { useMemo } from 'react';

import {
  Icon,
  Input,
  SizableText,
  Spinner,
  Stack,
  XStack,
  getFontSize,
} from '@onekeyhq/components';
import type { ISwapTokenBase } from '@onekeyhq/shared/types/swap/types';

interface ILimitRateInputProps {
  fromTokenInfo?: ISwapTokenBase;
  toTokenInfo?: ISwapTokenBase;
  onChangeText: (text: string) => void;
  onReverseChange: (reverse: boolean) => void;
  reverse: boolean;
  inputRate?: string;
  compact?: boolean;
  loading?: boolean;
  editable?: boolean;
  onBlur?: () => void;
  testID?: string;
}

const LimitRateInput = ({
  fromTokenInfo,
  toTokenInfo,
  onChangeText,
  onReverseChange,
  reverse,
  inputRate,
  compact,
  loading,
  editable,
  onBlur,
  testID,
}: ILimitRateInputProps) => {
  const currency = useMemo(
    () => ({
      from: !reverse
        ? (fromTokenInfo?.symbol ?? '-')
        : (toTokenInfo?.symbol ?? '-'),
      to: !reverse
        ? (toTokenInfo?.symbol ?? '-')
        : (fromTokenInfo?.symbol ?? '-'),
    }),
    [fromTokenInfo, toTokenInfo, reverse],
  );
  return (
    <XStack
      testID={testID}
      gap="$1"
      alignItems="center"
      {...(compact && { flex: 1, minWidth: 0 })}
    >
      <SizableText
        size="$bodyMd"
        numberOfLines={1}
        flexShrink={0}
        {...(compact && { maxWidth: '34%' })}
        paddingRight={compact ? '$1.5' : '$3'}
      >
        {fromTokenInfo ? `1 ${currency.from} = ` : '-'}
      </SizableText>
      <XStack flex={1} minWidth={0} alignItems="center">
        <Input
          testID="swap-currency-input"
          key={`${currency.from}-${currency.to}`}
          autoScrollTopDelayMs={2500}
          keyboardType="decimal-pad"
          fontSize={getFontSize(compact ? '$headingXl' : '$heading3xl')}
          fontWeight="600"
          height={compact ? 36 : '$14'}
          size={compact ? 'small' : 'large'}
          {...(compact && {
            px: '$0',
            fontFamily: '$body',
            opacity: loading ? 0 : 1,
          })}
          editable={editable}
          onBlur={onBlur}
          focusVisibleStyle={undefined}
          containerProps={{
            flex: 1,
            borderWidth: 0,
            ...(compact && { minWidth: 0, bg: 'transparent' }),
          }}
          onChangeText={onChangeText}
          textAlign="right"
          value={inputRate ?? ''}
          placeholder={editable === false ? '--' : '0.0'}
        />
        {loading ? (
          <Stack
            position="absolute"
            right="$1"
            pointerEvents="none"
            testID="swap-twap-rate-loading"
          >
            <Spinner size="small" color="$iconSubdued" />
          </Stack>
        ) : null}
      </XStack>
      {toTokenInfo ? (
        <XStack
          testID={testID ? `${testID}-reverse` : undefined}
          {...(compact && { maxWidth: '28%' })}
          cursor="pointer"
          gap="$1"
          onPress={() => onReverseChange(!reverse)}
          alignItems="center"
          justifyContent="center"
        >
          <SizableText
            size="$bodyMd"
            {...(compact && { flexShrink: 1, numberOfLines: 1 })}
          >
            {currency.to}
          </SizableText>
          <Icon name="RepeatOutline" size="$2.5" />
        </XStack>
      ) : null}
    </XStack>
  );
};

export default LimitRateInput;
