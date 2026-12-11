import {
  PROPORTIONAL_NUMS,
  SizableText,
  XStack,
  YStack,
} from '@onekeyhq/components';
import NumberSizeableTextWrapper from '@onekeyhq/kit/src/components/NumberSizeableTextWrapper';

// How far a hidden amount's asterisks drop, as a share of their size
export const ASTERISK_DROP = 0.16;

export function TotalValue({
  value,
  currency,
  fontSize,
  isHidden,
}: {
  value: number;
  currency: string;
  fontSize: number;
  isHidden: boolean;
}) {
  const textProps = {
    numberOfLines: 1,
    fontSize,
    lineHeight: fontSize,
    fontWeight: 500,
    fontVariant: PROPORTIONAL_NUMS,
  } as const;
  // The currency sign's side bearing, so the glyph, not its box, lines up
  // with the label and the buttons. A shift rather than a margin, which would
  // take the width from the number and cut it short
  const x = -Math.round(fontSize / 21);
  if (isHidden) {
    // Asterisks sit at the cap height; lowered, they center on the line the
    // digits fill
    return (
      <SizableText
        {...textProps}
        x={x}
        y={Math.round(fontSize * ASTERISK_DROP)}
      >
        ****
      </SizableText>
    );
  }
  const amount = (
    <NumberSizeableTextWrapper
      {...textProps}
      splitDecimal
      formatter="value"
      formatterOptions={{ currency }}
    >
      {String(Math.abs(value))}
    </NumberSizeableTextWrapper>
  );
  // The value formatter writes a negative as "< 0.01", so the sign goes in
  // front of the formatted amount
  return value < 0 ? (
    <XStack ai="baseline" minWidth={0} x={x}>
      <SizableText {...textProps}>-</SizableText>
      {amount}
    </XStack>
  ) : (
    <YStack minWidth={0} x={x}>
      {amount}
    </YStack>
  );
}
