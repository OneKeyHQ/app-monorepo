import { SizableText } from '@onekeyhq/components';

export function PositionLeverageBadge({
  marginMode,
  leverage,
}: {
  marginMode: string;
  leverage: number | string;
}) {
  return (
    <SizableText
      bg="$bgSubdued"
      borderRadius={2}
      px="$1"
      color="$textSubdued"
      fontSize={10}
    >
      {marginMode} {leverage}x
    </SizableText>
  );
}
