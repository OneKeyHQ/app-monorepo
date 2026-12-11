import { memo } from 'react';

import { useIntl } from 'react-intl';

import { SizableText, XStack } from '@onekeyhq/components';
import type { ISizableTextProps, IXStackProps } from '@onekeyhq/components';
import { ETranslations } from '@onekeyhq/shared/src/locale';

type ITradingBadgeStyleProps = {
  px?: IXStackProps['px'];
  bg?: IXStackProps['bg'];
  color?: ISizableTextProps['color'];
};

export function TradingBadge({
  label,
  px = '$1',
  bg = '$bgSubdued',
  color = '$textSubdued',
}: ITradingBadgeStyleProps & { label: string }) {
  return (
    <XStack
      borderRadius="$1"
      bg={bg}
      justifyContent="center"
      alignItems="center"
      px={px}
      flexShrink={0}
    >
      <SizableText color={color} fontSize={10} lineHeight={16}>
        {label}
      </SizableText>
    </XStack>
  );
}

export const TradingModeBadge = memo(
  ({ isSpot, ...style }: ITradingBadgeStyleProps & { isSpot: boolean }) => {
    const intl = useIntl();
    return (
      <TradingBadge
        {...style}
        label={intl.formatMessage({
          id: isSpot
            ? ETranslations.dexmarket_spot
            : ETranslations.perp_label_perp,
        })}
      />
    );
  },
);
TradingModeBadge.displayName = 'TradingModeBadge';
