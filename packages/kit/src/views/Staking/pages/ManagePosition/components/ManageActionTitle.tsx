import { SizableText, XStack, YStack } from '@onekeyhq/components';
import { Token } from '@onekeyhq/kit/src/components/Token';

// A one-side window's title: what it does, over the token it does it with
export function ManageActionTitle({
  action,
  symbol,
  tokenImageUri,
}: {
  action: string;
  symbol: string;
  tokenImageUri?: string;
}) {
  return (
    <YStack gap="$0.5">
      <SizableText size="$bodySm" color="$textSubdued">
        {action}
      </SizableText>
      <XStack gap="$1.5" ai="center">
        <Token size="xs" tokenImageUri={tokenImageUri} />
        <SizableText size="$bodyLgMedium">{symbol}</SizableText>
      </XStack>
    </YStack>
  );
}
