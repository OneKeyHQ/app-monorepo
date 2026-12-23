import { Progress, SizableText, XStack } from '@onekeyhq/components';

export function TwapOpenOrderProgress({ value }: { value: number }) {
  return (
    <XStack alignItems="center" gap="$2" my="$-1.5">
      <Progress flex={1} value={value} size="small" animated={false} />
      <SizableText size="$bodySm" color="$textSubdued">
        {`${value}%`}
      </SizableText>
    </XStack>
  );
}
