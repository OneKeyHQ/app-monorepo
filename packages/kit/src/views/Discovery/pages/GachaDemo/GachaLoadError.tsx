import { Button, Empty, SizableText, XStack } from '@onekeyhq/components';

export function GachaLoadError({
  title,
  testID,
  onRetry,
  compact = false,
}: {
  title: string;
  testID: string;
  onRetry: () => void;
  compact?: boolean;
}) {
  if (compact) {
    return (
      <XStack ai="center" jc="center" flexWrap="wrap" gap="$2" py="$3">
        <SizableText size="$bodySm" color="$textSubdued">
          {title}
        </SizableText>
        <Button
          testID={testID}
          size="small"
          variant="tertiary"
          icon="RefreshCwOutline"
          onPress={onRetry}
        >
          重试
        </Button>
      </XStack>
    );
  }
  return (
    <Empty
      flex={1}
      minHeight={240}
      illustration="GlobeError"
      illustrationProps={{ size: 80, mb: '$3' }}
      title={title}
      titleProps={{ size: '$headingLg', mb: 0 }}
      buttonProps={{
        testID,
        children: '重试',
        mt: '$4',
        variant: 'secondary',
        onPress: onRetry,
      }}
    />
  );
}
