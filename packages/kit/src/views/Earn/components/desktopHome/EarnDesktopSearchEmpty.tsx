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
  query,
  kind,
  testID,
}: {
  children: ReactNode;
  onClear: () => void;
  query: string;
  kind: 'tokens' | 'pairs';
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
          {intl.formatMessage(
            {
              id:
                kind === 'tokens'
                  ? ETranslations.earn_search_no_tokens_match__title
                  : ETranslations.earn_search_no_pairs_match__title,
            },
            { query: query.trim() },
          )}
        </SizableText>
        <Button
          testID={testID}
          size="small"
          variant="secondary"
          onPress={onClear}
        >
          {intl.formatMessage({ id: ETranslations.earn_clear_search__action })}
        </Button>
      </YStack>
    </YStack>
  );
}
