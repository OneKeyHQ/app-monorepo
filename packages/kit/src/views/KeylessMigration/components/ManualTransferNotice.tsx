import { Icon, SizableText, XStack } from '@onekeyhq/components';

export function ManualTransferNotice({ text }: { text?: string }) {
  if (!text) return null;
  return (
    <XStack
      alignSelf="stretch"
      p="$3"
      gap="$2"
      borderRadius="$3"
      bg="$bgCautionSubdued"
      testID="keyless-migration-manual-transfer-notice"
    >
      <Icon name="InfoCircleOutline" size="$5" color="$iconCaution" />
      <SizableText flex={1} size="$bodySmMedium" color="$textCaution">
        {text}
      </SizableText>
    </XStack>
  );
}
