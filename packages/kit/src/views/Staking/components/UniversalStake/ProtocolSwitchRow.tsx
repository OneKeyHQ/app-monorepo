import type { ReactNode } from 'react';

import {
  Icon,
  SizableText,
  Skeleton,
  XStack,
  YStack,
} from '@onekeyhq/components';

import { ProtocolImage } from '../ProtocolDisplayShared';

export function ProtocolSwitchRow({
  logoURI,
  networkLogoURI,
  name,
  subtitle,
  aprElement,
  tvlText,
  isLoading,
  isSwitchEnabled,
  showChevron,
  nameAccessory,
  onPress,
  testID,
}: {
  logoURI?: string;
  networkLogoURI?: string;
  name: string;
  // Badges after the name
  nameAccessory?: ReactNode;
  subtitle?: string;
  aprElement: ReactNode;
  tvlText?: string;
  isLoading?: boolean;
  isSwitchEnabled: boolean;
  showChevron: boolean;
  onPress: () => void;
  testID?: string;
}) {
  let nameLine: ReactNode = (
    <SizableText size="$bodyLgMedium" numberOfLines={1} flex={1}>
      {name}
    </SizableText>
  );
  if (isLoading && !name) {
    nameLine = <Skeleton h="$5" w={96} borderRadius="$2" />;
  } else if (nameAccessory) {
    nameLine = (
      <XStack ai="center" gap="$1.5" minWidth={0}>
        <SizableText size="$bodyLgMedium" numberOfLines={1} flexShrink={1}>
          {name}
        </SizableText>
        {nameAccessory}
      </XStack>
    );
  }
  return (
    <XStack
      testID={testID}
      role={isSwitchEnabled ? 'button' : undefined}
      userSelect={isSwitchEnabled ? 'none' : undefined}
      alignItems="center"
      justifyContent="space-between"
      gap="$3"
      // The logo starts where the amount box's text and the rows below do;
      // a rate with nothing after it ends where their values end, and a
      // chevron's glyph has its own inner space, so less room on its side
      pl="$3.5"
      pr={showChevron ? '$3' : '$3.5'}
      py="$2"
      bg="$bgSubdued"
      // The amount box's corners, as every block in the form has them
      borderRadius="$3"
      borderCurve="continuous"
      hoverStyle={isSwitchEnabled ? { bg: '$bgHover' } : undefined}
      pressStyle={isSwitchEnabled ? { bg: '$bgActive' } : undefined}
      onPress={isSwitchEnabled ? onPress : undefined}
    >
      <XStack flex={1} minWidth={0} gap="$3" alignItems="center">
        <ProtocolImage logoURI={logoURI} networkLogoURI={networkLogoURI} />
        <YStack flex={1} minWidth={0} gap="$0.5">
          {nameLine}
          {/* A long vault name takes a second line in a narrow form, as the
              name is what tells the vaults apart */}
          {subtitle ? (
            <SizableText size="$bodyMd" color="$textSubdued" numberOfLines={2}>
              {subtitle}
            </SizableText>
          ) : null}
        </YStack>
      </XStack>
      <XStack alignItems="center" gap="$1" flexShrink={0}>
        <YStack alignItems="flex-end" gap="$0.5">
          {aprElement}
          {tvlText ? (
            <SizableText size="$bodySm" color="$textSubdued">
              {`TVL ${tvlText}`}
            </SizableText>
          ) : null}
        </YStack>
        {showChevron ? (
          <Icon
            name="ChevronGrabberVerSolid"
            color={isSwitchEnabled ? '$iconSubdued' : '$iconDisabled'}
            size="$5"
          />
        ) : null}
      </XStack>
    </XStack>
  );
}
