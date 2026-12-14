import { memo } from 'react';

import {
  IconButton,
  NumberSizeableText,
  SizableText,
  XStack,
} from '@onekeyhq/components';
import type { IIconButtonProps } from '@onekeyhq/components';
import { Token } from '@onekeyhq/kit/src/components/Token';
import { MAX_GACHA_PACK_QUANTITY } from '@onekeyhq/shared/src/routes/discovery';

import { usdtLogoURI } from './renaissNetwork';

function QuantityButton({
  testID,
  disabled,
  ...props
}: Pick<
  IIconButtonProps,
  'icon' | 'accessibilityLabel' | 'testID' | 'onPress' | 'disabled'
>) {
  return (
    <IconButton
      {...props}
      testID={testID}
      disabled={disabled}
      group
      size="small"
      iconSize="$4"
      variant="tertiary"
      m="$0"
      minWidth={32}
      minHeight={32}
      hoverStyle={{ bg: '$transparent' }}
      pressStyle={{ bg: '$transparent' }}
      iconProps={
        disabled
          ? undefined
          : {
              '$group-hover': { color: '$iconHover' },
              '$group-press': { color: '$iconActive' },
            }
      }
    />
  );
}

export const PackQuantitySelector = memo(function PackQuantitySelector({
  balance,
  quantity,
  disabled,
  onChange,
  onReceive,
}: {
  balance: string | undefined;
  quantity: number;
  disabled?: boolean;
  onChange: (quantity: number) => void;
  onReceive?: () => void;
}) {
  return (
    <XStack width="100%" ai="stretch" minHeight={32} gap="$3">
      <XStack
        flex={1}
        minWidth={0}
        px="$2"
        gap="$2"
        bg="$bgStrong"
        borderRadius="$2.5"
        ai="center"
      >
        <Token size="xs" symbol="USDT" tokenImageUri={usdtLogoURI} />
        <NumberSizeableText
          size="$bodyMdMedium"
          formatter="balance"
          accessibilityLabel={`USDT 余额 ${balance ?? '--'}`}
          flex={1}
          textAlign="center"
          numberOfLines={1}
        >
          {balance ?? '--'}
        </NumberSizeableText>
        <IconButton
          testID="gacha-receive-usdt"
          icon="PlusCircleSolid"
          iconSize="$4.5"
          iconProps={{
            color: disabled || !onReceive ? '$iconDisabled' : '$iconSuccess',
          }}
          size="small"
          variant="tertiary"
          hotKey
          accessibilityLabel="接收 USDT"
          disabled={disabled || !onReceive}
          onPress={onReceive}
        />
      </XStack>
      <XStack
        flex={1}
        minWidth={0}
        px="$2"
        ai="center"
        jc="space-between"
        bg="$bgStrong"
        borderRadius="$2.5"
      >
        <QuantityButton
          testID="gacha-quantity-minus"
          icon="MinusLargeOutline"
          accessibilityLabel="减少一包"
          disabled={disabled || quantity <= 1}
          onPress={() => onChange(quantity - 1)}
        />
        <SizableText
          size="$bodyMdMedium"
          minWidth={22}
          textAlign="center"
          accessibilityLabel={`开包数量，${quantity} 包`}
          accessibilityLiveRegion="polite"
        >
          {quantity}
        </SizableText>
        <QuantityButton
          testID="gacha-quantity-plus"
          icon="PlusLargeOutline"
          accessibilityLabel="增加一包"
          disabled={disabled || quantity >= MAX_GACHA_PACK_QUANTITY}
          onPress={() => onChange(quantity + 1)}
        />
      </XStack>
    </XStack>
  );
});
