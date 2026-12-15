/* cspell:ignore Infini */
import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';

import { useIntl } from 'react-intl';
import {
  Animated,
  PanResponder,
  Image as RNImage,
  StyleSheet,
} from 'react-native';

import type { IVideoRef, IVideoSource } from '@onekeyhq/components';
import {
  Badge,
  Button,
  Dialog,
  EVideoResizeMode,
  Icon,
  IconButton,
  LinearGradient,
  Page,
  SizableText,
  Stack,
  Swiper,
  Theme,
  Toast,
  Video,
  XStack,
  YStack,
  getTokenValue,
  useMedia,
} from '@onekeyhq/components';
import { isImageSourceArray } from '@onekeyhq/components/src/primitives/Image/utils';
import { fs } from '@onekeyhq/components/src/utils/scale';
import { AccountSelectorProviderMirror } from '@onekeyhq/kit/src/components/AccountSelector';
import { useOneKeyAuth } from '@onekeyhq/kit/src/components/OneKeyAuth/useOneKeyAuth';
import useAppNavigation from '@onekeyhq/kit/src/hooks/useAppNavigation';
import { useActiveAccount } from '@onekeyhq/kit/src/states/jotai/contexts/accountSelector';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import { defaultLogger } from '@onekeyhq/shared/src/logger/logger';
import platformEnv from '@onekeyhq/shared/src/platformEnv';
import { EModalAddressRiskCheckRoutes } from '@onekeyhq/shared/src/routes/addressRiskCheck';
import { EModalBulkCopyAddressesRoutes } from '@onekeyhq/shared/src/routes/bulkCopyAddresses';
import { EModalBulkExportHistoryRoutes } from '@onekeyhq/shared/src/routes/bulkExportHistory';
import { EModalRoutes } from '@onekeyhq/shared/src/routes/modal';
import type { EPrimeFeatures } from '@onekeyhq/shared/src/routes/prime';
import { EModalSettingRoutes } from '@onekeyhq/shared/src/routes/setting';
import { ETabRoutes } from '@onekeyhq/shared/src/routes/tab';
import networkUtils from '@onekeyhq/shared/src/utils/networkUtils';
import openUrlUtils from '@onekeyhq/shared/src/utils/openUrlUtils';
import { EAccountSelectorSceneName } from '@onekeyhq/shared/types';

import { useBulkSendModeDialog } from '../../../BulkSend/hooks/useBulkSendModeDialog';
import { useNavigateToBulkSend } from '../../../BulkSend/hooks/useNavigateToBulkSend';
import { useNavigateToApprovalList } from '../../../Home/hooks/useNavigateToApprovalList';
import { showIntercom } from '../../../Intercom/client';
import { PrimePackagesFetchFailed } from '../../components/PrimePurchaseDialog/PrimePackagesFetchFailed';
import { usePrimeRequirements } from '../../hooks/usePrimeRequirements';
import { usePrimeSubscriptionPackages } from '../../hooks/usePrimeSubscriptionPackages';

import {
  PRIME_FEATURE_INTROS,
  getPrimeFeatureIntroCtaKind,
} from './primeFeatureIntroUtils';
import { primeFeatureVideoCache } from './primeFeatureVideoCache';

import type {
  IPrimeFeatureIntro,
  IPrimeFeatureIntroPosterSource,
} from './primeFeatureIntroUtils';
import type { ISubscriptionPeriod } from '../../hooks/usePrimePaymentTypes';
import type { ImageSourcePropType, LayoutChangeEvent } from 'react-native';

type IPrimeFeatureIntroContentProps = {
  selectedFeature?: EPrimeFeatures;
  selectedSubscriptionPeriod?: ISubscriptionPeriod;
  networkId?: string;
  onClose?: () => void | Promise<void>;
  mode?: 'content' | 'page' | 'dialog';
};

const styles = StyleSheet.create({
  featureMediaFill: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    width: '100%',
    height: '100%',
    transform: [{ scale: 1.01 }],
  },
});

const MEDIA_HEIGHT = 400;
const MEDIA_ASPECT_RATIO = 16 / 10;
const DETAIL_ROW_MAX_WIDTH = 320;
const ICON_MEDIA_HERO_BOX_SIZE = 56;
const ICON_MEDIA_HERO_ICON_SIZE = '$8';
const ICON_MEDIA_HERO_GRADIENT_COLORS = ['#39DB00', '#00C9A5'];
const ICON_MEDIA_DETAIL_DESC_COLOR = 'rgba(255, 255, 255, 0.72)';
const ICON_MEDIA_DETAIL_SEPARATOR_COLOR = 'rgba(255, 255, 255, 0.12)';
const PRIME_FEATURE_DIALOG_BG = '#0f0f0f';
const ICON_DETAIL_ICON_SLOT_SIZE = 28;
const ICON_DETAIL_ICON_SIZE = 24;
const PAGINATION_BUTTON_VERTICAL_OFFSET = 24;
const DIALOG_FOOTER_BOTTOM_PADDING = 20;
const MOBILE_DIALOG_VIDEO_LOAD_DELAY_MS = 300;
const VIDEO_END_PAUSE_MS = 1000;
const VIDEO_POSTER_FADE_DURATION_MS = 220;
const ANDROID_VIDEO_ACTIVATE_DELAY_MS = 120;
const DIALOG_CONTENT_SWIPE_THRESHOLD = 32;
const primeFeatureOverlayButtonIconProps = { color: '$whiteA10' } as const;
const primeFeatureOverlayButtonHoverStyle = { bg: '$whiteA4' } as const;
const primeFeatureOverlayButtonPressStyle = { bg: '$whiteA5' } as const;
const closeButtonIconProps = { color: '$whiteA10' } as const;
const closeButtonHoverStyle = { bg: '$whiteA5' } as const;
const closeButtonPressStyle = { bg: '$whiteA6' } as const;
const mobileDialogConfirmButtonStyle = {
  bg: '$whiteA12',
  color: '$blackA12',
  hoverStyle: { bg: '$whiteA11' },
  pressStyle: { bg: '$whiteA10' },
} as const;

function getInitialIndex({
  features,
  selectedFeature,
}: {
  features: IPrimeFeatureIntro[];
  selectedFeature?: EPrimeFeatures;
}) {
  const index = features.findIndex((feature) => feature.id === selectedFeature);
  return index >= 0 ? index : 0;
}

function getPosterImageSource(
  posterSource: IPrimeFeatureIntroPosterSource,
): ImageSourcePropType {
  if (typeof posterSource === 'string') {
    return { uri: posterSource };
  }
  return posterSource;
}

function getVideoPoster(
  posterSource: IPrimeFeatureIntroPosterSource,
): string | undefined {
  if (typeof posterSource === 'string') {
    return posterSource;
  }
  if (
    !platformEnv.isNative &&
    !isImageSourceArray(posterSource) &&
    typeof posterSource !== 'number' &&
    typeof posterSource.uri === 'string'
  ) {
    return posterSource.uri;
  }
  return undefined;
}

function getRemoteVideoUri(source: IVideoSource | undefined) {
  if (typeof source === 'string') {
    return source;
  }
  if (typeof source === 'object' && typeof source.uri === 'string') {
    return source.uri;
  }
  return undefined;
}

// Resolves the source the player may load. Where the platform needs a complete
// local copy first (iOS), this stays undefined until the download finishes, so
// the poster keeps showing instead of a player stuck on a partial file.
// `shouldPrepare` is true while the slide is active; each activation retries a
// failed download.
function usePlayableVideoSource({
  source,
  shouldPrepare,
}: {
  source: IVideoSource | undefined;
  shouldPrepare: boolean;
}): { source: IVideoSource | undefined; invalidate: () => void } {
  const remoteUri = primeFeatureVideoCache.requiresDownload
    ? getRemoteVideoUri(source)
    : undefined;
  const [downloadedUri, setDownloadedUri] = useState(() =>
    remoteUri ? primeFeatureVideoCache.getDownloadedUri(remoteUri) : undefined,
  );
  // After a local copy fails to play, wait for the next activation before
  // downloading it again.
  const waitForNextActivationRef = useRef(false);

  const invalidate = useCallback(() => {
    if (!remoteUri) {
      return;
    }
    waitForNextActivationRef.current = true;
    primeFeatureVideoCache.forget(remoteUri);
    setDownloadedUri(undefined);
  }, [remoteUri]);

  useEffect(() => {
    if (!shouldPrepare) {
      waitForNextActivationRef.current = false;
      return;
    }
    if (!remoteUri || downloadedUri || waitForNextActivationRef.current) {
      return;
    }
    let isCancelled = false;
    primeFeatureVideoCache.download(remoteUri).then(
      (uri) => {
        if (!isCancelled) {
          setDownloadedUri(uri);
        }
      },
      (error: unknown) => {
        // Keep the poster; the next activation retries the download.
        defaultLogger.app.error.log(
          `Prime feature video download failed: ${
            error instanceof Error ? error.message : String(error)
          }`,
        );
      },
    );
    return () => {
      isCancelled = true;
    };
  }, [downloadedUri, remoteUri, shouldPrepare]);

  if (!remoteUri) {
    return { source, invalidate };
  }
  return {
    source: downloadedUri ? { uri: downloadedUri } : undefined,
    invalidate,
  };
}

function PrimeFeaturePaginationButton({
  direction,
  isVisible,
  onPress,
}: {
  direction: 'previous' | 'next';
  isVisible: boolean;
  onPress: () => void;
}) {
  if (!isVisible) {
    return null;
  }

  return (
    <Stack
      position="absolute"
      top={0}
      bottom={0}
      left={direction === 'previous' ? 16 : undefined}
      right={direction === 'next' ? 16 : undefined}
      zIndex={2}
      justifyContent="center"
      alignItems="center"
    >
      <IconButton
        testID={`prime-feature-intro-${direction}`}
        icon={
          direction === 'previous'
            ? 'ChevronLeftOutline'
            : 'ChevronRightOutline'
        }
        variant="tertiary"
        size="medium"
        hoverStyle={primeFeatureOverlayButtonHoverStyle}
        pressStyle={primeFeatureOverlayButtonPressStyle}
        iconProps={primeFeatureOverlayButtonIconProps}
        onPress={onPress}
      />
    </Stack>
  );
}

const PrimeFeatureMedia = memo(
  ({
    feature,
    isActive,
    canLoadVideo = true,
  }: {
    feature: IPrimeFeatureIntro;
    isActive: boolean;
    canLoadVideo?: boolean;
  }) => {
    const intl = useIntl();
    const [shouldLoadVideo, setShouldLoadVideo] = useState(
      canLoadVideo && isActive,
    );
    const [shouldPlayVideo, setShouldPlayVideo] = useState(false);
    const posterOpacity = useRef(new Animated.Value(1)).current;
    const videoRef = useRef<IVideoRef>(null);
    // Whether the mounted player has a frame to show. A player kept mounted
    // while its slide is off screen may never have loaded (e.g. offline), so
    // returning to the slide must not hide the poster before it is ready.
    const isVideoReadyRef = useRef(false);
    const {
      source: playableVideoSource,
      invalidate: invalidatePlayableVideoSource,
    } = usePlayableVideoSource({
      source:
        feature.media.type === 'video' ? feature.media.getSource() : undefined,
      shouldPrepare: shouldLoadVideo && isActive,
    });
    const shouldMountVideo = shouldLoadVideo && !!playableVideoSource;
    const videoLoopControllerRef = useRef<{
      endTimer: ReturnType<typeof setTimeout> | null;
      hasHandledEnd: boolean;
      isActive: boolean;
    }>({
      endTimer: null,
      hasHandledEnd: false,
      isActive,
    });

    const clearVideoEndTimer = useCallback(() => {
      const controller = videoLoopControllerRef.current;
      if (controller.endTimer) {
        clearTimeout(controller.endTimer);
        controller.endTimer = null;
      }
    }, []);

    const resetVideoToPoster = useCallback(() => {
      posterOpacity.stopAnimation();
      posterOpacity.setValue(1);
      setShouldPlayVideo(false);
    }, [posterOpacity]);

    const showVideo = useCallback(() => {
      if (!videoLoopControllerRef.current.isActive) {
        return;
      }

      setShouldPlayVideo(true);
      posterOpacity.stopAnimation();
      if (platformEnv.isNativeAndroid) {
        posterOpacity.setValue(0);
        return;
      }
      Animated.timing(posterOpacity, {
        toValue: 0,
        duration: VIDEO_POSTER_FADE_DURATION_MS,
        useNativeDriver: true,
      }).start();
    }, [posterOpacity]);

    useEffect(() => {
      if (feature.media.type !== 'video') {
        return;
      }

      let loadVideoTimer: ReturnType<typeof setTimeout> | undefined;
      const controller = videoLoopControllerRef.current;
      const wasActive = controller.isActive;
      controller.isActive = isActive;
      clearVideoEndTimer();
      resetVideoToPoster();
      controller.hasHandledEnd = false;

      const loadActiveVideo = () => {
        setShouldLoadVideo(true);
        // Native waits for onReadyForDisplay before lifting the poster.
        if (
          !wasActive &&
          videoRef.current &&
          (!platformEnv.isNative || isVideoReadyRef.current)
        ) {
          videoRef.current.seek(0);
          videoRef.current.resume();
          showVideo();
        }
      };

      if (isActive && canLoadVideo) {
        if (platformEnv.isNativeAndroid && !wasActive) {
          setShouldLoadVideo(false);
          loadVideoTimer = setTimeout(
            loadActiveVideo,
            ANDROID_VIDEO_ACTIVATE_DELAY_MS,
          );
        } else {
          loadActiveVideo();
        }
      } else if (!canLoadVideo || platformEnv.isNativeAndroid) {
        setShouldLoadVideo(false);
      }

      return () => {
        if (loadVideoTimer) {
          clearTimeout(loadVideoTimer);
        }
        clearVideoEndTimer();
      };
    }, [
      canLoadVideo,
      clearVideoEndTimer,
      feature.media.type,
      isActive,
      resetVideoToPoster,
      showVideo,
    ]);

    useEffect(() => {
      if (!shouldMountVideo) {
        isVideoReadyRef.current = false;
      }
    }, [shouldMountVideo]);

    const handleVideoReadyForDisplay = useCallback(() => {
      isVideoReadyRef.current = true;
      showVideo();
    }, [showVideo]);

    const handleVideoError = useCallback(() => {
      isVideoReadyRef.current = false;
      resetVideoToPoster();
      // Drop a local copy that cannot be played (e.g. purged by the OS).
      invalidatePlayableVideoSource();
    }, [invalidatePlayableVideoSource, resetVideoToPoster]);

    const handleVideoEnded = useCallback(() => {
      const controller = videoLoopControllerRef.current;
      if (!controller.isActive || controller.hasHandledEnd) {
        return;
      }

      controller.hasHandledEnd = true;
      clearVideoEndTimer();
      controller.endTimer = setTimeout(() => {
        controller.endTimer = null;
        if (!controller.isActive) {
          return;
        }

        videoRef.current?.seek(0);
        videoRef.current?.resume();
        controller.hasHandledEnd = false;
      }, VIDEO_END_PAUSE_MS);
    }, [clearVideoEndTimer]);

    if (feature.media.type === 'video') {
      const posterSource = feature.media.getPosterSource();
      const posterImageSource = getPosterImageSource(posterSource);
      const shouldUseNativePosterOverlay = platformEnv.isNative;

      return (
        <>
          {shouldMountVideo ? (
            <Video
              ref={videoRef}
              source={playableVideoSource}
              style={styles.featureMediaFill}
              resizeMode={EVideoResizeMode.COVER}
              repeat={false}
              muted
              paused={
                !isActive || (shouldUseNativePosterOverlay && !shouldPlayVideo)
              }
              poster={
                shouldUseNativePosterOverlay
                  ? undefined
                  : getVideoPoster(posterSource)
              }
              onReadyForDisplay={
                shouldUseNativePosterOverlay
                  ? handleVideoReadyForDisplay
                  : undefined
              }
              onEnd={handleVideoEnded}
              onError={
                shouldUseNativePosterOverlay ? handleVideoError : undefined
              }
            />
          ) : null}
          {shouldUseNativePosterOverlay ? (
            <Animated.Image
              style={[styles.featureMediaFill, { opacity: posterOpacity }]}
              resizeMode="cover"
              source={posterImageSource}
            />
          ) : null}
          {!shouldUseNativePosterOverlay && !shouldMountVideo ? (
            <RNImage
              style={styles.featureMediaFill}
              resizeMode="cover"
              source={posterImageSource}
            />
          ) : null}
        </>
      );
    }

    if (feature.media.type === 'icon') {
      return (
        <YStack
          w="100%"
          h="100%"
          px="$6"
          pt={72}
          pb="$6"
          gap="$8"
          alignItems="center"
          justifyContent="flex-start"
        >
          <LinearGradient
            colors={ICON_MEDIA_HERO_GRADIENT_COLORS}
            start={{ x: 0, y: 0 }}
            end={{ x: 0, y: 1 }}
            w={ICON_MEDIA_HERO_BOX_SIZE}
            h={ICON_MEDIA_HERO_BOX_SIZE}
            borderRadius="$4"
            alignItems="center"
            justifyContent="center"
            flexShrink={0}
          >
            <Icon
              name={feature.media.icon}
              size={ICON_MEDIA_HERO_ICON_SIZE}
              color="$whiteA12"
            />
          </LinearGradient>
          {feature.details.length > 0 ? (
            <YStack w="100%" maxWidth={DETAIL_ROW_MAX_WIDTH}>
              {feature.details.map((detail, index) => (
                <XStack
                  key={`${feature.id}-${detail.title}`}
                  w="100%"
                  gap="$3"
                  alignItems="flex-start"
                  pt={index === 0 ? '$0' : '$4'}
                  mt={index === 0 ? '$0' : '$4'}
                  borderTopWidth={index === 0 ? 0 : StyleSheet.hairlineWidth}
                  borderTopColor={ICON_MEDIA_DETAIL_SEPARATOR_COLOR}
                >
                  <Stack
                    w={ICON_DETAIL_ICON_SLOT_SIZE}
                    h={ICON_DETAIL_ICON_SLOT_SIZE}
                    alignItems="center"
                    justifyContent="center"
                    flexShrink={0}
                  >
                    <Icon
                      name={detail.icon}
                      size={ICON_DETAIL_ICON_SIZE}
                      color="$brand9"
                    />
                  </Stack>
                  <YStack flex={1} minWidth={0} gap="$1">
                    <SizableText
                      size="$bodyLgMedium"
                      color="$whiteA12"
                      textAlign="left"
                    >
                      {intl.formatMessage({
                        id: detail.title,
                      })}
                    </SizableText>
                    <SizableText
                      size="$bodyMd"
                      color={ICON_MEDIA_DETAIL_DESC_COLOR}
                      textAlign="left"
                    >
                      {intl.formatMessage({
                        id: detail.description,
                      })}
                    </SizableText>
                  </YStack>
                </XStack>
              ))}
            </YStack>
          ) : null}
        </YStack>
      );
    }

    return null;
  },
);
PrimeFeatureMedia.displayName = 'PrimeFeatureMedia';

export function PrimeFeatureIntroContent({
  selectedFeature,
  selectedSubscriptionPeriod,
  networkId,
  onClose,
  mode = 'content',
}: IPrimeFeatureIntroContentProps) {
  const intl = useIntl();
  const navigation = useAppNavigation();
  const { gtMd } = useMedia();
  const {
    isReady: isAuthReady,
    isLoggedIn,
    isPrimeSubscriptionActive,
    isPrimeActive,
  } = useOneKeyAuth();
  const {
    activeAccount: { wallet, account, network, indexedAccount },
  } = useActiveAccount({ num: 0 });
  const navigateToBulkSend = useNavigateToBulkSend();
  const showBulkSendModeDialog = useBulkSendModeDialog();
  const navigateToApprovalList = useNavigateToApprovalList();
  const handlePurchaseStart = useCallback(async () => {
    if (mode === 'dialog') {
      await onClose?.();
    }
  }, [mode, onClose]);
  const { ensurePrimeSubscriptionActive } = usePrimeRequirements({
    onPurchase: handlePurchaseStart,
    networkId: networkId ?? network?.id,
  });

  const features = PRIME_FEATURE_INTROS;

  const initialIndex = useMemo(
    () => getInitialIndex({ features, selectedFeature }),
    [features, selectedFeature],
  );
  const [activeIndex, setActiveIndex] = useState(initialIndex);
  const goToFeatureIndexRef = useRef<((index: number) => void) | null>(null);
  const loggedUpsellFeatureIdsRef = useRef(new Set<EPrimeFeatures>());
  const featureActionSubmittingRef = useRef(false);
  const usePageFooter = mode === 'page';
  const useDialogFooter = mode === 'dialog';
  // The side panel shares the popup's narrow layout, where arrows are the only
  // mouse-friendly way to page.
  const shouldShowExtensionPagination =
    (platformEnv.isExtensionUiPopup || platformEnv.isExtensionUiSidePanel) &&
    !gtMd;
  const shouldDelayVideoLoad = useDialogFooter && !gtMd;
  const [canLoadVideo, setCanLoadVideo] = useState(!shouldDelayVideoLoad);

  useEffect(() => {
    setActiveIndex(initialIndex);
  }, [initialIndex]);

  useEffect(() => {
    if (!shouldDelayVideoLoad) {
      setCanLoadVideo(true);
      return;
    }

    setCanLoadVideo(false);
    const timer = setTimeout(() => {
      setCanLoadVideo(true);
    }, MOBILE_DIALOG_VIDEO_LOAD_DELAY_MS);

    return () => clearTimeout(timer);
  }, [shouldDelayVideoLoad]);

  const activeFeature = features[activeIndex] ?? features[0];
  const [extensionMediaWidth, setExtensionMediaWidth] = useState(0);
  const handleExtensionMediaLayout = useCallback((event: LayoutChangeEvent) => {
    setExtensionMediaWidth(event.nativeEvent.layout.width);
  }, []);
  const mediaHeight =
    platformEnv.isExtension &&
    activeFeature?.media.type === 'video' &&
    extensionMediaWidth > 0
      ? Math.min(MEDIA_HEIGHT, extensionMediaWidth / MEDIA_ASPECT_RATIO)
      : MEDIA_HEIGHT;
  const activeFeatureId = activeFeature?.id;
  const subscriptionPeriod = selectedSubscriptionPeriod ?? 'P1Y';
  const [isFooterActionLoading, setIsFooterActionLoading] = useState(false);

  useEffect(() => {
    setIsFooterActionLoading(false);
    featureActionSubmittingRef.current = false;
  }, [activeFeatureId]);

  useEffect(() => {
    if (!isAuthReady) {
      return;
    }
    if (!activeFeatureId) {
      return;
    }
    if (loggedUpsellFeatureIdsRef.current.has(activeFeatureId)) {
      return;
    }
    loggedUpsellFeatureIdsRef.current.add(activeFeatureId);
    defaultLogger.prime.subscription.primeUpsellShow({
      featureName: activeFeatureId,
      entryPoint: 'primePage',
      isPrimeActive,
    });
  }, [activeFeatureId, isAuthReady, isPrimeActive]);

  const ctaKind = getPrimeFeatureIntroCtaKind({
    featureId: activeFeature?.id,
    isPrimeSubscriptionActive: !!isPrimeSubscriptionActive,
  });
  const isComingSoon = !!activeFeature?.isComingSoon;
  const shouldUseSubscribeCta = ctaKind === 'subscribe';
  const shouldUseFeatureActionCta = ctaKind === 'featureAction';
  const shouldUseComingSoonCta = ctaKind === 'comingSoon';

  const shouldLoadPackages = shouldUseSubscribeCta;
  const { packages, isPackagesLoading, packagesFailure, reloadPackages } =
    usePrimeSubscriptionPackages({
      enabled: shouldLoadPackages,
    });

  const selectedPackage = useMemo(
    () =>
      packages?.find((item) => item.subscriptionPeriod === subscriptionPeriod),
    [packages, subscriptionPeriod],
  );
  const canSubscribe = Boolean(selectedPackage);

  const closeIntro = useCallback(async () => {
    await onClose?.();
  }, [onClose]);

  const closeIntroForFeatureAction = useCallback(async () => {
    try {
      await closeIntro();
    } catch (error) {
      featureActionSubmittingRef.current = false;
      throw error;
    }
  }, [closeIntro]);

  const handleFeatureAction = useCallback(async () => {
    if (!activeFeature?.action) {
      return;
    }
    if (featureActionSubmittingRef.current) {
      return;
    }
    featureActionSubmittingRef.current = true;

    defaultLogger.prime.subscription.primeFeatureCtaClick({
      featureName: activeFeature.id,
      entryPoint: 'primePage',
      isPrimeActive,
    });

    if (activeFeature.action === 'bulkCopyAddresses') {
      if (platformEnv.isWebDappMode) {
        Toast.message({
          title: intl.formatMessage({
            id: ETranslations.global_web_feature_not_available_go_to_app,
          }),
        });
        featureActionSubmittingRef.current = false;
        return;
      }
      const fallbackNetworkId = networkUtils.toNetworkIdFallback({
        networkId: networkId ?? network?.id,
        allNetworkFallbackToBtc: true,
      });
      if (!fallbackNetworkId) {
        featureActionSubmittingRef.current = false;
        return;
      }
      await closeIntroForFeatureAction();
      navigation.navigate(EModalRoutes.BulkCopyAddressesModal, {
        screen: EModalBulkCopyAddressesRoutes.BulkCopyAddressesModal,
        params: {
          networkId: fallbackNetworkId,
        },
      });
      return;
    }

    await closeIntroForFeatureAction();

    if (activeFeature.action === 'bulkSend') {
      showBulkSendModeDialog({
        onSelect: (bulkSendMode) => {
          void navigateToBulkSend({
            networkId: network?.id,
            accountId: account?.id,
            indexedAccountId: indexedAccount?.id,
            bulkSendMode,
          });
        },
      });
      return;
    }

    if (activeFeature.action === 'bulkRevoke') {
      void navigateToApprovalList({
        networkId: network?.id,
        accountId: account?.id,
        walletId: wallet?.id,
        indexedAccountId: indexedAccount?.id,
      });
      return;
    }

    if (activeFeature.action === 'notifications') {
      navigation.navigate(EModalRoutes.NotificationsModal);
      return;
    }

    if (activeFeature.action === 'historyExport') {
      navigation.pushModal(EModalRoutes.BulkExportHistoryModal, {
        screen: EModalBulkExportHistoryRoutes.BulkExportHistoryModal,
        params: {
          networkId: networkId ?? network?.id,
        },
      });
      return;
    }

    if (activeFeature.action === 'receiveRiskMonitoring') {
      navigation.pushModal(EModalRoutes.SettingModal, {
        screen: EModalSettingRoutes.SettingProtectModal,
      });
      return;
    }

    if (activeFeature.action === 'support') {
      void showIntercom();
      return;
    }

    if (activeFeature.action === 'addressRiskCheck') {
      navigation.pushModal(EModalRoutes.AddressRiskCheckModal, {
        screen: EModalAddressRiskCheckRoutes.AddressRiskCheckInput,
        params: { networkId: networkId ?? network?.id },
      });
      return;
    }

    if (activeFeature.action === 'browser') {
      if (platformEnv.isDesktop) {
        navigation.switchTab(ETabRoutes.MultiTabBrowser);
        return;
      }

      openUrlUtils.gotoDiscoveryTab();
    }
  }, [
    account?.id,
    activeFeature,
    closeIntroForFeatureAction,
    indexedAccount?.id,
    intl,
    isPrimeActive,
    navigateToApprovalList,
    navigateToBulkSend,
    navigation,
    network?.id,
    networkId,
    showBulkSendModeDialog,
    wallet?.id,
  ]);

  const handleSubscribe = useCallback(async () => {
    if (!activeFeature || isPackagesLoading || !canSubscribe) {
      return;
    }
    defaultLogger.prime.subscription.primeUpsellActionClick({
      featureName: activeFeature.id,
      entryPoint: 'primePage',
    });
    defaultLogger.prime.subscription.primeSubscribeButtonClick({
      subscriptionPeriod,
      featureName: activeFeature.id,
      isLoggedIn,
    });
    await ensurePrimeSubscriptionActive({
      skipDialogConfirm: true,
      selectedSubscriptionPeriod: subscriptionPeriod,
      featureName: activeFeature.id,
      freeTrial: selectedPackage?.freeTrial,
    });
  }, [
    activeFeature,
    canSubscribe,
    ensurePrimeSubscriptionActive,
    isLoggedIn,
    isPackagesLoading,
    selectedPackage?.freeTrial,
    subscriptionPeriod,
  ]);

  const ctaText = useMemo(() => {
    if (!activeFeature) {
      return '';
    }
    if (shouldUseFeatureActionCta && activeFeature.actionLabel) {
      return intl.formatMessage({
        id: activeFeature.actionLabel,
      });
    }
    if (shouldUseComingSoonCta) {
      return intl.formatMessage({
        id: ETranslations.id_prime_soon,
      });
    }
    if (!selectedPackage) {
      return intl.formatMessage({
        id: ETranslations.prime_subscribe,
      });
    }
    if (selectedPackage.freeTrial?.periodUnit === 'day') {
      return intl.formatMessage(
        { id: ETranslations.prime_start_free_trial_days },
        { count: selectedPackage.freeTrial.periodNumber },
      );
    }
    if (selectedPackage.freeTrial) {
      return intl.formatMessage({
        id: ETranslations.prime_start_free_trial,
      });
    }
    return subscriptionPeriod === 'P1Y'
      ? intl.formatMessage(
          {
            id: ETranslations.prime_subscribe_yearly_price,
          },
          {
            price: selectedPackage?.pricePerYearString,
          },
        )
      : intl.formatMessage(
          {
            id: ETranslations.prime_subscribe_monthly_price,
          },
          {
            price: selectedPackage?.pricePerMonthString,
          },
        );
  }, [
    activeFeature,
    intl,
    selectedPackage,
    shouldUseComingSoonCta,
    shouldUseFeatureActionCta,
    subscriptionPeriod,
  ]);

  const renderMedia = useCallback(
    ({ item }: { item: IPrimeFeatureIntro }) => (
      <Stack
        h={mediaHeight}
        w="100%"
        position="relative"
        alignItems="center"
        justifyContent="center"
        overflow="hidden"
        bg="$bgApp"
      >
        <PrimeFeatureMedia
          key={item.id}
          feature={item}
          isActive={item.id === activeFeature?.id}
          canLoadVideo={canLoadVideo}
        />
      </Stack>
    ),
    [activeFeature?.id, canLoadVideo, mediaHeight],
  );

  const showOverlayPaginationButton =
    features.length > 1 &&
    !platformEnv.isNative &&
    (gtMd || shouldShowExtensionPagination);
  const renderPagination = useCallback(
    ({
      currentIndex,
      goToNextIndex,
      gotToPrevIndex,
      goToIndex,
    }: {
      currentIndex: number;
      goToNextIndex: () => void;
      gotToPrevIndex: () => void;
      goToIndex: (index: number) => void;
    }) => {
      goToFeatureIndexRef.current = goToIndex;
      return showOverlayPaginationButton ? (
        <Stack
          position="absolute"
          top={PAGINATION_BUTTON_VERTICAL_OFFSET}
          bottom={-PAGINATION_BUTTON_VERTICAL_OFFSET}
          left={0}
          right={0}
          pointerEvents="box-none"
        >
          <PrimeFeaturePaginationButton
            isVisible={currentIndex !== 0}
            direction="previous"
            onPress={gotToPrevIndex}
          />
          <PrimeFeaturePaginationButton
            isVisible={currentIndex !== features.length - 1}
            direction="next"
            onPress={goToNextIndex}
          />
        </Stack>
      ) : null;
    },
    [features.length, showOverlayPaginationButton],
  );

  const dialogContentSwipeResponder = useMemo(
    () =>
      PanResponder.create({
        onMoveShouldSetPanResponder: (_, gestureState) =>
          Math.abs(gestureState.dx) > Math.abs(gestureState.dy) &&
          Math.abs(gestureState.dx) > 12,
        onPanResponderRelease: (_, gestureState) => {
          if (Math.abs(gestureState.dx) < DIALOG_CONTENT_SWIPE_THRESHOLD) {
            return;
          }
          const nextIndex =
            gestureState.dx < 0 ? activeIndex + 1 : activeIndex - 1;
          if (nextIndex < 0 || nextIndex >= features.length) {
            return;
          }
          goToFeatureIndexRef.current?.(nextIndex);
        },
      }),
    [activeIndex, features.length],
  );

  let contentHeight: number | string | undefined;
  if (usePageFooter) {
    contentHeight = '100%';
  } else if (useDialogFooter && gtMd && !platformEnv.isNative) {
    contentHeight = 'min(720px, calc(100vh - 64px))';
  } else if (!usePageFooter && gtMd) {
    contentHeight = 720;
  }
  let contentBorderRadius: '$0' | '$6' = '$0';
  if (!usePageFooter && (useDialogFooter || gtMd)) {
    contentBorderRadius = '$6';
  }
  const contentMaxWidth = usePageFooter || !gtMd ? undefined : 640;
  const shouldSquareBottomContentCorners = useDialogFooter && !gtMd;
  // The Dialog frame applies the bottom safe-area inset itself, so the footer
  // only needs its design padding — adding safeAreaBottom here too would
  // double-stack the inset on notched iOS.
  const dialogFooterBottomPadding = DIALOG_FOOTER_BOTTOM_PADDING;
  const shouldShowFooterAction =
    shouldUseSubscribeCta ||
    shouldUseFeatureActionCta ||
    shouldUseComingSoonCta;
  const isFooterActionDisabled =
    shouldUseComingSoonCta ||
    (shouldUseSubscribeCta &&
      (isPackagesLoading || isFooterActionLoading || !canSubscribe));

  const handleFooterAction = useCallback(async () => {
    if (isFooterActionLoading) {
      return;
    }
    if (!shouldShowFooterAction || shouldUseComingSoonCta) {
      return;
    }
    // Only the subscribe flow shows a loading spinner; feature actions navigate
    // away immediately.
    const shouldShowLoading = shouldUseSubscribeCta;
    try {
      if (shouldShowLoading) {
        setIsFooterActionLoading(true);
      }
      await (shouldUseSubscribeCta ? handleSubscribe() : handleFeatureAction());
    } finally {
      if (shouldShowLoading) {
        setIsFooterActionLoading(false);
      }
    }
  }, [
    handleFeatureAction,
    handleSubscribe,
    isFooterActionLoading,
    shouldShowFooterAction,
    shouldUseComingSoonCta,
    shouldUseSubscribeCta,
  ]);

  const handleIndicatorPress = (index: number) => {
    if (index === activeIndex) {
      return;
    }
    goToFeatureIndexRef.current?.(index);
  };

  const footerIndicators =
    features.length > 1 ? (
      <XStack gap="$0.5" justifyContent="center" alignItems="center">
        {features.map((feature, index) => (
          <Stack
            key={feature.id}
            p="$0.5"
            borderRadius="$full"
            role="button"
            testID={`prime-feature-intro-indicator-${index}`}
            onPress={() => handleIndicatorPress(index)}
          >
            <Stack
              w={index === activeIndex ? '$4' : '$1.5'}
              h="$1.5"
              borderRadius="$full"
              bg="$text"
              opacity={index === activeIndex ? 1 : 0.35}
            />
          </Stack>
        ))}
      </XStack>
    ) : null;

  const featureSummary = (
    <YStack gap="$2" alignItems="center">
      <XStack
        gap="$2"
        alignItems="center"
        justifyContent="center"
        flexWrap="wrap"
      >
        <SizableText textAlign="center" size="$headingXl" flexShrink={1}>
          {intl.formatMessage({
            id: activeFeature.title,
          })}
        </SizableText>
        {isComingSoon ? (
          <Badge badgeSize="sm" flexShrink={0}>
            <Badge.Text>
              {intl.formatMessage({
                id: ETranslations.id_prime_soon,
              })}
            </Badge.Text>
          </Badge>
        ) : null}
        {activeFeature.isAppOnly ? (
          <Badge badgeSize="sm" flexShrink={0}>
            <Badge.Text>
              {intl.formatMessage({
                id: ETranslations.prime_app_only__title,
              })}
            </Badge.Text>
          </Badge>
        ) : null}
      </XStack>
      <SizableText
        textAlign="center"
        size="$bodyLg"
        color="$textSubdued"
        height={fs(24) * 2}
        numberOfLines={2}
        ellipsizeMode="tail"
      >
        {intl.formatMessage(
          {
            id: activeFeature.description,
          },
          activeFeature.descriptionValues,
        )}
      </SizableText>
    </YStack>
  );

  const packagesFailureContent =
    shouldUseSubscribeCta && packagesFailure ? (
      <PrimePackagesFetchFailed
        failure={packagesFailure}
        onRetry={reloadPackages}
      />
    ) : null;

  const footerInfo = (
    <YStack gap="$4">
      {featureSummary}
      {footerIndicators}
      {packagesFailureContent}
    </YStack>
  );

  const customFooterAction = shouldShowFooterAction ? (
    <Button
      testID="prime-feature-intro-cta"
      size="large"
      variant="primary"
      alignSelf={gtMd ? 'flex-end' : 'stretch'}
      disabled={isFooterActionDisabled}
      loading={isFooterActionLoading}
      onPress={() => {
        void handleFooterAction();
      }}
    >
      {ctaText}
    </Button>
  ) : null;

  const customFooterContent = (
    <YStack px="$6" pt="$5" pb="$6" gap="$4" bg="$bgApp">
      {footerInfo}
      {customFooterAction}
    </YStack>
  );

  const pageFooterSummary = (
    <YStack bg="$bgApp" flex={1} minHeight={0} px="$6" pt="$5">
      {featureSummary}
    </YStack>
  );

  const shouldRenderPageFooter =
    usePageFooter && (platformEnv.isExtension || shouldShowFooterAction);
  let extensionFooterMinHeight: number | undefined;
  if (platformEnv.isExtension) {
    // Button's transparent borders sit outside its text and vertical padding.
    extensionFooterMinHeight =
      getTokenValue(gtMd ? '$9' : '$12', 'size') +
      2 * getTokenValue('$px', 'size');
  }
  let footerStatusText: string | undefined;
  if (ctaKind === 'availableInApp') {
    footerStatusText = intl.formatMessage({
      id: ETranslations.prime_available_in_app__title,
    });
  } else if (ctaKind === 'alwaysOn') {
    footerStatusText = intl.formatMessage({
      id: ETranslations.prime_always_on__title,
    });
  }
  const footerStatus = footerStatusText ? (
    <Stack
      testID="prime-feature-intro-status"
      width="100%"
      height={extensionFooterMinHeight}
      alignItems="center"
      justifyContent="center"
    >
      <SizableText size="$bodyMd" color="$textSubdued" textAlign="center">
        {footerStatusText}
      </SizableText>
    </Stack>
  ) : undefined;

  // Desktop renders this as the dialog footer's extraContent; mobile renders it
  // inline above the footer with swipe-to-change-feature handlers attached.
  const dialogFooterInfo = (
    <YStack
      px="$5"
      pt="$5"
      pb={shouldShowFooterAction ? '$4' : '$5'}
      gap="$4"
      bg="$bgApp"
      {...(!gtMd ? (dialogContentSwipeResponder.panHandlers as any) : {})}
    >
      {footerInfo}
    </YStack>
  );

  return (
    <Theme name="dark">
      <YStack
        bg="$bgApp"
        borderTopLeftRadius={contentBorderRadius}
        borderTopRightRadius={contentBorderRadius}
        borderBottomLeftRadius={
          shouldSquareBottomContentCorners ? '$0' : contentBorderRadius
        }
        borderBottomRightRadius={
          shouldSquareBottomContentCorners ? '$0' : contentBorderRadius
        }
        overflow="hidden"
        width="100%"
        maxWidth={contentMaxWidth}
        height={contentHeight}
      >
        {useDialogFooter ? (
          <IconButton
            testID="prime-feature-intro-close"
            position="absolute"
            top="$5"
            right="$5"
            zIndex={3}
            icon="CrossedSmallOutline"
            size="small"
            bg="$whiteA4"
            hoverStyle={closeButtonHoverStyle}
            pressStyle={closeButtonPressStyle}
            iconProps={closeButtonIconProps}
            onPress={() => {
              void closeIntro();
            }}
          />
        ) : null}
        <Stack
          h={mediaHeight}
          onLayout={
            platformEnv.isExtension ? handleExtensionMediaLayout : undefined
          }
          flexShrink={0}
          position="relative"
          overflow="hidden"
          bg="$bgApp"
        >
          <Stack position="absolute" top={0} bottom={0} left={-1} right={-1}>
            <Swiper
              // Swiper caches item geometry; keep it in sync with extension resizing.
              key={
                platformEnv.isExtension
                  ? `${extensionMediaWidth}-${mediaHeight}`
                  : undefined
              }
              height={mediaHeight}
              // Avoid scroll anchoring to virtual spacers when the panel resizes.
              {...(platformEnv.isExtension
                ? { windowSize: features.length * 2 + 1 }
                : undefined)}
              index={activeIndex}
              data={features}
              keyExtractor={(item: IPrimeFeatureIntro) => item.id}
              onChangeIndex={({ index }) => setActiveIndex(index)}
              renderItem={renderMedia}
              renderPagination={renderPagination}
              overflow="hidden"
            />
          </Stack>
        </Stack>

        {usePageFooter ? pageFooterSummary : null}

        {useDialogFooter && !gtMd ? dialogFooterInfo : null}

        {!usePageFooter && !useDialogFooter ? (
          <YStack bg="$bgApp" flex={1} minHeight={0} position="relative">
            <YStack position="absolute" left="$0" right="$0" bottom="$0">
              {customFooterContent}
            </YStack>
          </YStack>
        ) : null}
      </YStack>
      {shouldRenderPageFooter ? (
        <Page.Footer>
          <Page.FooterActions
            p="$5"
            pt="$3"
            gap="$4"
            $gtMd={{
              flexDirection: 'column',
              alignItems: 'stretch',
            }}
            buttonContainerProps={{
              justifyContent: 'flex-end',
              minHeight: extensionFooterMinHeight,
              width: footerStatusText ? '100%' : undefined,
            }}
            confirmButton={footerStatus}
            confirmButtonProps={
              shouldShowFooterAction
                ? {
                    disabled: isFooterActionDisabled,
                    loading: isFooterActionLoading,
                    testID: 'prime-feature-intro-cta',
                  }
                : undefined
            }
            onConfirm={
              shouldShowFooterAction
                ? () => {
                    void handleFooterAction();
                  }
                : undefined
            }
            onConfirmText={ctaText}
          >
            {footerIndicators}
            {packagesFailureContent}
          </Page.FooterActions>
        </Page.Footer>
      ) : null}
      {useDialogFooter ? (
        <Dialog.Footer
          showCancelButton={false}
          showConfirmButton={shouldShowFooterAction}
          footerProps={{
            bg: gtMd ? '$bgApp' : PRIME_FEATURE_DIALOG_BG,
            pb: dialogFooterBottomPadding,
          }}
          confirmButtonProps={{
            disabled: isFooterActionDisabled,
            testID: 'prime-feature-intro-cta',
            ...(!gtMd ? mobileDialogConfirmButtonStyle : undefined),
          }}
          onConfirm={({ preventClose }) => {
            preventClose();
            return handleFooterAction();
          }}
          onConfirmText={ctaText}
          extraContent={gtMd ? dialogFooterInfo : undefined}
        />
      ) : null}
    </Theme>
  );
}

export function showPrimeFeatureIntroDialog(
  props: Omit<IPrimeFeatureIntroContentProps, 'onClose' | 'mode'>,
) {
  const dialogInstanceRef: {
    current: ReturnType<typeof Dialog.show> | undefined;
  } = {
    current: undefined,
  };
  const closeDialog = async () => {
    await dialogInstanceRef.current?.close();
  };
  const dialogInstance = Dialog.show({
    testID: 'prime-feature-intro-dialog',
    showFooter: true,
    showCancelButton: false,
    showConfirmButton: false,
    showHeader: false,
    contentContainerProps: {
      p: '$0',
      px: '$0',
      pb: '$0',
      bg: PRIME_FEATURE_DIALOG_BG,
    },
    floatingPanelProps: {
      bg: PRIME_FEATURE_DIALOG_BG,
      width: platformEnv.isWebMobile ? '100%' : 640,
      maxWidth: '100%',
      height:
        platformEnv.isWebMobile || platformEnv.isNative
          ? undefined
          : 'min(720px, calc(100vh - 64px))',
      overflow: 'hidden',
    },
    renderContent: (
      <AccountSelectorProviderMirror
        config={{
          sceneName: EAccountSelectorSceneName.home,
        }}
        enabledNum={[0]}
      >
        <PrimeFeatureIntroContent
          {...props}
          mode="dialog"
          onClose={closeDialog}
        />
      </AccountSelectorProviderMirror>
    ),
  });
  dialogInstanceRef.current = dialogInstance;
  return dialogInstance;
}
