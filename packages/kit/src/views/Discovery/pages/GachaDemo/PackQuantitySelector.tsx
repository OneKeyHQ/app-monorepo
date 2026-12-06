import { IconButton, SizableText, XStack } from '@onekeyhq/components';

export const MAX_PACK_QUANTITY = 10;

export function PackQuantitySelector({
  quantity,
  onChange,
}: {
  quantity: number;
  onChange: (quantity: number) => void;
}) {
  return (
    <XStack ai="center" jc="space-between" gap="$3">
      <SizableText size="$bodyMdMedium">开包数量</SizableText>
      <XStack ai="center" bg="$bgStrong" borderRadius="$2">
        <IconButton
          testID="gacha-quantity-minus"
          icon="MinusLargeOutline"
          size="small"
          iconSize="$4"
          variant="tertiary"
          accessibilityLabel="减少一包"
          m="$0"
          minWidth={32}
          minHeight={32}
          disabled={quantity <= 1}
          onPress={() => onChange(quantity - 1)}
        />
        <SizableText
          size="$bodySmMedium"
          minWidth={22}
          textAlign="center"
          accessibilityLiveRegion="polite"
        >
          {quantity}
        </SizableText>
        <IconButton
          testID="gacha-quantity-plus"
          icon="PlusLargeOutline"
          size="small"
          iconSize="$4"
          variant="tertiary"
          accessibilityLabel="增加一包"
          m="$0"
          minWidth={32}
          minHeight={32}
          disabled={quantity >= MAX_PACK_QUANTITY}
          onPress={() => onChange(quantity + 1)}
        />
      </XStack>
    </XStack>
  );
}
