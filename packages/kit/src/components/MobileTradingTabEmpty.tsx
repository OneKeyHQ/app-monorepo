import { Illustration, SizableText, YStack } from '@onekeyhq/components';

export function MobileTradingTabEmptyContent({ title }: { title: string }) {
  return (
    <YStack alignItems="center" maxWidth={280}>
      {/* Trim the artwork's transparent edges so the visible group is centered. */}
      <Illustration name="Orders" size={120} mt={-24} mb={-20} />
      <SizableText size="$headingMd" color="$text" textAlign="center">
        {title}
      </SizableText>
    </YStack>
  );
}

export function MobileTradingTabEmpty({
  title,
  description,
  descriptionSize = '$bodySm',
}: {
  title: string;
  description?: string;
  descriptionSize?: '$bodySm' | '$bodyLg';
}) {
  return (
    <YStack
      flexGrow={1}
      alignItems="center"
      justifyContent="center"
      px="$5"
      py="$6"
    >
      <MobileTradingTabEmptyContent title={title} />
      {description ? (
        <SizableText
          mt="$2"
          maxWidth={320}
          size={descriptionSize}
          color="$textSubdued"
          textAlign="center"
        >
          {description}
        </SizableText>
      ) : null}
    </YStack>
  );
}
