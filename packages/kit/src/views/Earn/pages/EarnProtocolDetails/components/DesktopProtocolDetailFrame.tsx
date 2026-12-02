import type { ReactNode } from 'react';

import { useIntl } from 'react-intl';
import Svg, { Path } from 'react-native-svg';

import {
  Button,
  SizableText,
  Stack,
  XStack,
  YStack,
  useTheme,
} from '@onekeyhq/components';
import { Token } from '@onekeyhq/kit/src/components/Token';
import { useNetworkLogoUri } from '@onekeyhq/kit/src/hooks/useNetworkLogoUri';
import { PageFrame } from '@onekeyhq/kit/src/views/Staking/components/PageFrame';
import { OverviewSkeleton } from '@onekeyhq/kit/src/views/Staking/components/StakingSkeleton';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import platformEnv from '@onekeyhq/shared/src/platformEnv';

const ghostMask = {
  WebkitMaskImage: 'linear-gradient(180deg, #000 15%, transparent 100%)',
  maskImage: 'linear-gradient(180deg, #000 15%, transparent 100%)',
};

function GhostBar({
  width,
  height = 12,
}: {
  width: number | '100%' | '58%';
  height?: number;
}) {
  return (
    <Stack width={width} height={height} borderRadius="$2" bg="$bgSubdued" />
  );
}

function DesktopOverviewSkeleton() {
  return (
    <YStack testID="earn-desktop-detail-overview-loading">
      <OverviewSkeleton cellGap="$1" />
    </YStack>
  );
}

function DesktopErrorIdentity({
  symbol,
  logoURI,
  networkId,
}: {
  symbol: string;
  logoURI?: string;
  networkId?: string;
}) {
  const networkLogoUri = useNetworkLogoUri({
    networkId,
    resumeOnEffectReconnect: true,
  });
  return (
    <XStack ai="center" gap="$3" minHeight="$10">
      <Token
        size="lg"
        tokenImageUri={logoURI}
        networkImageUri={networkLogoUri}
      />
      <SizableText size="$headingLg" numberOfLines={1} flexShrink={1}>
        {symbol}
      </SizableText>
    </XStack>
  );
}

export function DesktopProtocolDetailFrame({
  children,
  loading,
  error,
  onRefresh,
  isVault = false,
  symbol,
  logoURI,
  networkId,
}: {
  children: ReactNode;
  loading: boolean;
  error: boolean;
  onRefresh: () => void;
  isVault?: boolean;
  symbol: string;
  logoURI?: string;
  networkId?: string;
}) {
  const intl = useIntl();
  const theme = useTheme();
  if (platformEnv.isDesktop && error && !loading) {
    return (
      <YStack testID="earn-desktop-detail-error">
        <DesktopErrorIdentity
          symbol={symbol}
          logoURI={logoURI}
          networkId={networkId}
        />
        <YStack
          mt="$5"
          gap="$5"
          pointerEvents="none"
          aria-hidden
          accessibilityElementsHidden
          importantForAccessibility="no-hide-descendants"
          style={ghostMask}
        >
          <XStack gap="$2" minWidth={0} overflow="hidden">
            <Stack w={76} h={28} borderRadius="$full" bg="$bgSubdued" />
            <Stack w={128} h={28} borderRadius="$full" bg="$bgSubdued" />
            <Stack w={148} h={28} borderRadius="$full" bg="$bgSubdued" />
          </XStack>
          <YStack gap="$2">
            <GhostBar width="100%" />
            <GhostBar width="58%" />
          </YStack>
          <YStack gap="$3" mt="$2">
            <GhostBar width={36} />
            <GhostBar width={156} height={36} />
          </YStack>
          <Svg
            width="100%"
            height={140}
            viewBox="0 0 600 140"
            preserveAspectRatio="none"
          >
            <Path
              d="M0 112 C56 104 98 118 156 96 S262 64 332 78 S462 46 600 30"
              fill="none"
              stroke={theme.text.val}
              strokeOpacity={0.1}
              strokeWidth={2}
            />
          </Svg>
        </YStack>
        <YStack ai="center" mt="$1" gap="$3">
          <SizableText size="$headingSm" textAlign="center">
            {intl.formatMessage({
              id: isVault
                ? ETranslations.earn_vault_load_failed__msg
                : ETranslations.global_an_error_occurred,
            })}
          </SizableText>
          <Button
            testID="earn-desktop-detail-retry"
            size="small"
            variant="secondary"
            onPress={onRefresh}
          >
            {intl.formatMessage({ id: ETranslations.global_retry })}
          </Button>
        </YStack>
      </YStack>
    );
  }

  return (
    <PageFrame
      LoadingSkeleton={DesktopOverviewSkeleton}
      loading={loading}
      error={error}
      onRefresh={onRefresh}
    >
      {children}
    </PageFrame>
  );
}
