import type { ReactNode } from 'react';

import { useIntl } from 'react-intl';

import { Button, SizableText, Stack, YStack } from '@onekeyhq/components';
import { ETranslations } from '@onekeyhq/shared/src/locale';

export function EarnDesktopEmptyPlaceholder({
  width,
  height = 12,
}: {
  width: number;
  height?: number;
}) {
  return <Stack w={width} h={height} borderRadius="$full" bg="$bgActive" />;
}

export function EarnDesktopSearchEmpty({
  children,
  onClear,
  testID,
}: {
  children: ReactNode;
  onClear: () => void;
  testID: string;
}) {
  const intl = useIntl();
  return (
    <YStack>
      <YStack
        pointerEvents="none"
        aria-hidden
        style={{
          WebkitMaskImage:
            'linear-gradient(180deg, #000 10%, transparent 100%)',
          maskImage: 'linear-gradient(180deg, #000 10%, transparent 100%)',
        }}
      >
        {children}
      </YStack>
      <YStack ai="center" pt="$1" pb="$8" gap="$3">
        <SizableText size="$headingMd" textAlign="center">
          {intl.formatMessage({
            id: ETranslations.global_search_no_results_title,
          })}
        </SizableText>
        <Button
          testID={testID}
          size="small"
          variant="secondary"
          onPress={onClear}
        >
          {intl.formatMessage({ id: ETranslations.global_clear })}
        </Button>
      </YStack>
    </YStack>
  );
}
