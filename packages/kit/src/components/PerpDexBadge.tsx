import { memo } from 'react';

import { useIntl } from 'react-intl';

import { SizableText, XStack, YStack } from '@onekeyhq/components';
import type { IXStackProps } from '@onekeyhq/components';
import { LazyPopover } from '@onekeyhq/components/src/actions/LazyPopover';
import { LazyTooltip } from '@onekeyhq/components/src/actions/LazyTooltip';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import platformEnv from '@onekeyhq/shared/src/platformEnv';

function getPerpDexDescriptionId(dexLabel?: string) {
  switch (dexLabel?.toLowerCase()) {
    case 'xyz':
      return ETranslations.perp_xyz_market__desc;
    case 'para':
      return ETranslations.perp_para_market__desc;
    case 'io':
      return ETranslations.perp_io_market__desc;
    default:
      return undefined;
  }
}

export const PerpDexBadge = memo(
  ({
    compact,
    dexLabel,
    height,
    testID,
    interactive = true,
    showUnknownLabel = false,
    borderRadius = '$1',
  }: {
    compact?: boolean;
    dexLabel?: string;
    height?: number;
    testID?: string;
    interactive?: boolean;
    showUnknownLabel?: boolean;
    borderRadius?: IXStackProps['borderRadius'];
  }) => {
    const intl = useIntl();
    const descriptionId = getPerpDexDescriptionId(dexLabel);

    if (!dexLabel || (!descriptionId && !showUnknownLabel)) {
      return null;
    }

    const label = dexLabel.toLowerCase();
    const badgeText = (
      <SizableText color="$textInfo" fontSize={10} lineHeight={16}>
        {label}
      </SizableText>
    );
    const badge = (
      <XStack
        borderRadius={borderRadius}
        bg="$bgInfo"
        justifyContent="center"
        alignItems="center"
        px={compact ? '$1' : '$1.5'}
        height={height}
        testID={testID}
      >
        {badgeText}
      </XStack>
    );

    if (!interactive || !descriptionId) {
      return badge;
    }

    const description = intl.formatMessage({ id: descriptionId });
    if (platformEnv.isNative) {
      return (
        <LazyPopover
          title={label}
          placement="top"
          renderTrigger={badge}
          renderContent={
            <YStack px="$5" pb="$4" maxWidth={360}>
              <SizableText size="$bodyLg">{description}</SizableText>
            </YStack>
          }
        />
      );
    }

    return (
      <LazyTooltip
        placement="top"
        renderTrigger={badge}
        renderContent={
          <SizableText size="$bodySm" maxWidth={320}>
            {description}
          </SizableText>
        }
      />
    );
  },
);
PerpDexBadge.displayName = 'PerpDexBadge';
