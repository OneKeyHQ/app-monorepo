import type { ReactNode } from 'react';

import { Badge, Icon, SizableText, Stack, XStack } from '@onekeyhq/components';
import { NetworkAvatarBase } from '@onekeyhq/kit/src/components/NetworkAvatar';
import accountUtils from '@onekeyhq/shared/src/utils/accountUtils';
import type { IKeylessMigrationAssetItem } from '@onekeyhq/shared/types/keylessMigration';

const HEADER_HEIGHT = '$10';

export function MigrationNetworkHeader({
  asset,
  collapsed,
  onToggle,
  testID,
  children,
}: {
  asset: IKeylessMigrationAssetItem;
  collapsed: boolean;
  onToggle: () => void;
  testID: string;
  children: ReactNode;
}) {
  return (
    <XStack
      testID={testID}
      render={<button type="button" aria-label={asset.networkName} />}
      role="button"
      focusable
      aria-expanded={!collapsed}
      onPress={onToggle}
      userSelect="none"
      cursor="pointer"
      flex={1}
      alignItems="center"
      gap="$1.5"
      minHeight={HEADER_HEIGHT}
      px="$2"
      borderWidth={0}
      bg="$bgSubdued"
      borderRadius="$2"
      hoverStyle={{ bg: '$bgHover' }}
      focusVisibleStyle={{
        outlineWidth: 2,
        outlineStyle: 'solid',
        outlineColor: '$focusRing',
        outlineOffset: -2,
      }}
      pressStyle={{ opacity: 0.7 }}
    >
      <NetworkAvatarBase
        size="$6"
        logoURI={asset.networkLogoURI ?? ''}
        networkName={asset.networkName}
      />
      <XStack flex={1} minWidth={0} alignItems="center" gap="$1">
        <SizableText flexShrink={1} numberOfLines={1} size="$headingSm">
          {asset.networkName}
        </SizableText>
        <Icon
          name={
            collapsed ? 'ChevronRightSmallOutline' : 'ChevronDownSmallOutline'
          }
          color="$iconSubdued"
          size="$4"
        />
      </XStack>
      {children}
    </XStack>
  );
}

export const compactSourceText = {
  fontSize: 10,
  lineHeight: 14,
  color: '$textSubdued',
} as const;

export function MigrationSourceInfo({
  asset,
  compact = false,
}: {
  asset: Pick<
    IKeylessMigrationAssetItem,
    'sourceAddress' | 'sourceAccountName' | 'sourceDeriveLabel'
  >;
  compact?: boolean;
}) {
  const textProps = compact
    ? compactSourceText
    : ({ size: '$bodyXs', color: '$textSubdued' } as const);
  const address = accountUtils.shortenAddress({
    address: asset.sourceAddress,
    leadingLength: 6,
    trailingLength: 4,
    minLength: 10,
  });
  return (
    <XStack
      alignItems="center"
      flex={1}
      minWidth={0}
      gap={compact ? '$1' : '$1.5'}
      flexWrap="wrap"
      py={compact ? '$0' : '$1'}
    >
      <SizableText
        {...(compact ? compactSourceText : { size: '$bodySmMedium' as const })}
        numberOfLines={1}
        maxWidth="100%"
      >
        {asset.sourceAccountName}
      </SizableText>
      <XStack alignItems="center" gap="$1" maxWidth="100%" flexWrap="wrap">
        <SizableText {...textProps} selectable={false}>
          {address}
        </SizableText>
        {asset.sourceDeriveLabel ? (
          <Badge
            badgeSize="sm"
            badgeType="default"
            px={compact ? '$1' : '$1.5'}
            py={compact ? '$0' : '$0.5'}
          >
            <SizableText {...textProps}>{asset.sourceDeriveLabel}</SizableText>
          </Badge>
        ) : null}
      </XStack>
    </XStack>
  );
}

export function MigrationGroupLine({ last }: { last: boolean }) {
  return (
    <Stack
      position="absolute"
      left="$3"
      top="$0"
      bottom={last ? '50%' : '$0'}
      width="$1.5"
      borderLeftWidth={1}
      borderBottomWidth={last ? 1 : 0}
      borderBottomLeftRadius={last ? '$1' : '$0'}
      borderColor="$borderSubdued"
      pointerEvents="none"
    />
  );
}
