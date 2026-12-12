import type { ComponentType, ReactNode } from 'react';

import { useIntl } from 'react-intl';
import Svg, { Path } from 'react-native-svg';

import {
  Button,
  IconButton,
  LinearGradient,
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

// The ghost page fades out downward. Native has no CSS mask, so there a
// gradient in the page's color covers it instead
const ghostMask = {
  WebkitMaskImage: 'linear-gradient(180deg, #000 15%, transparent 100%)',
  maskImage: 'linear-gradient(180deg, #000 15%, transparent 100%)',
};
const GHOST_FADE_LOCATIONS = [0.15, 1] as const;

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

function ErrorIdentity({
  name,
  logoURI,
  networkId,
  phoneLayout,
  onShare,
}: {
  name: string;
  logoURI?: string;
  networkId?: string;
  phoneLayout: boolean;
  onShare?: () => void;
}) {
  const intl = useIntl();
  const networkLogoUri = useNetworkLogoUri({
    networkId,
    resumeOnEffectReconnect: true,
  });
  return (
    <XStack ai="center" gap="$3" minHeight="$10">
      <XStack ai="center" gap="$3" flex={1} minWidth={0}>
        <Token
          size="lg"
          tokenImageUri={logoURI}
          networkImageUri={networkLogoUri}
        />
        {/* The name row as the loaded page draws it, so a retry that
            succeeds does not move it */}
        <SizableText
          size={phoneLayout ? '$headingLg' : '$headingXl'}
          numberOfLines={1}
          flexShrink={1}
        >
          {name}
        </SizableText>
      </XStack>
      {onShare ? (
        <XStack w={30} h={30} ai="center" jc="center" flexShrink={0}>
          <IconButton
            testID="earn-desktop-detail-error-share"
            aria-label={intl.formatMessage({ id: ETranslations.explore_share })}
            icon="ShareOutline"
            size="small"
            variant="tertiary"
            iconColor="$iconSubdued"
            onPress={onShare}
          />
        </XStack>
      ) : null}
    </XStack>
  );
}

/**
 * The vault page's frame: its loading skeleton, and when the details fail,
 * the vault's own name row over a faded outline of the page with "Couldn't
 * load this vault" and Retry (D311, P230), on every layout and platform. The
 * share link needs only the route, so Share stays in the name row.
 */
export function DesktopProtocolDetailFrame({
  children,
  loading,
  error,
  onRefresh,
  symbol,
  logoURI,
  networkId,
  onShare,
  LoadingSkeleton = DesktopOverviewSkeleton,
  phoneLayout = false,
}: {
  children: ReactNode;
  loading: boolean;
  error: boolean;
  onRefresh: () => void;
  // The name the page goes by: the vault's, else the token's
  symbol: string;
  logoURI?: string;
  networkId?: string;
  onShare?: () => void;
  LoadingSkeleton?: ComponentType;
  phoneLayout?: boolean;
}) {
  const intl = useIntl();
  const theme = useTheme();
  if (error && !loading) {
    const bgApp = String(theme.bgApp.val);
    return (
      <YStack testID="earn-desktop-detail-error">
        <ErrorIdentity
          name={symbol}
          logoURI={logoURI}
          networkId={networkId}
          phoneLayout={phoneLayout}
          onShare={onShare}
        />
        <YStack
          mt="$5"
          gap="$5"
          pointerEvents="none"
          aria-hidden
          accessibilityElementsHidden
          importantForAccessibility="no-hide-descendants"
          style={platformEnv.isNative ? undefined : ghostMask}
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
          {platformEnv.isNative ? (
            <LinearGradient
              testID="earn-desktop-detail-error-fade"
              position="absolute"
              top={0}
              right={0}
              bottom={0}
              left={0}
              colors={[`${bgApp}00`, bgApp]}
              locations={GHOST_FADE_LOCATIONS}
            />
          ) : null}
        </YStack>
        <YStack ai="center" mt="$1" gap="$3">
          <SizableText size="$headingSm" textAlign="center">
            {intl.formatMessage({
              id: ETranslations.earn_vault_load_failed__msg,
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
      LoadingSkeleton={LoadingSkeleton}
      loading={loading}
      error={error}
      onRefresh={onRefresh}
    >
      {children}
    </PageFrame>
  );
}
