import { useCallback, useEffect, useRef, useState } from 'react';

import { useIntl } from 'react-intl';

import {
  Button,
  IconButton,
  Image,
  SizableText,
  Stack,
  XStack,
  useOnRouterChange,
} from '@onekeyhq/components';
import type { IStackProps } from '@onekeyhq/components';
import { useMedia } from '@onekeyhq/components/src/hooks/useStyle';
import { WEB_MOBILE_BOTTOM_TAB_BAR_HEIGHT } from '@onekeyhq/components/src/layouts/Navigation/Tab/TabBar/MobileBottomTabBar';
import Logo from '@onekeyhq/kit/assets/logo_round_decorated.png';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import { defaultLogger } from '@onekeyhq/shared/src/logger/logger';
import { getLoggerUtmParamsFromUrl } from '@onekeyhq/shared/src/logger/utmParams';
import platformEnv from '@onekeyhq/shared/src/platformEnv';
import { buildWebOpenInAppDeepLink } from '@onekeyhq/shared/src/utils/webOpenInAppUtils';

import {
  isIOSSafariBrowser,
  openAppViaDeepLink,
  redirectToStore,
  scheduleDeepLinkFallbackHint,
} from '../../views/Home/utils/deepLinkLaunchUtils';

import {
  isWebOpenInAppBannerDismissed,
  isWebOpenInAppBannerExcludedPath,
  markWebOpenInAppBannerDismissed,
  shouldShowWebOpenInAppBanner,
  syncSmartAppBannerArgument,
} from './webOpenInAppBannerUtils';

const BANNER_WEB_STYLE = {
  position: 'fixed',
  bottom: `var(${WEB_MOBILE_BOTTOM_TAB_BAR_HEIGHT}, env(safe-area-inset-bottom, 0px))`,
  left: 0,
  right: 0,
} as IStackProps['$platform-web'];

const isBannerPlatform =
  !!platformEnv.isWeb &&
  !platformEnv.isWebEmbed &&
  shouldShowWebOpenInAppBanner({
    isWebMobileAndroid: !!platformEnv.isWebMobileAndroid,
    isWebMobileIOS: !!platformEnv.isWebMobileIOS,
    isIOSSafari: isIOSSafariBrowser(),
  });

// Read once at startup, before client-side navigation drops the query.
const landingUtmParams = getLoggerUtmParamsFromUrl(globalThis.location?.href);

function buildCurrentPageDeepLink() {
  return buildWebOpenInAppDeepLink(globalThis.location.href, {
    landingUtmParams,
  });
}

function getCurrentPathname() {
  return globalThis.location?.pathname ?? '';
}

/**
 * Mobile web "open in App" banner (OK-65687). Opens the installed App on the
 * current page with the page's utm_* params, which the App reports against
 * its own instance id. iOS Safari uses the Smart App Banner instead; this
 * component only keeps that banner's app-argument on the current page.
 */
export function WebOpenInAppBanner() {
  const intl = useIntl();
  const { md: isMobileLayout } = useMedia();
  const [isDismissed, setIsDismissed] = useState(() =>
    isWebOpenInAppBannerDismissed(),
  );
  const [pathname, setPathname] = useState(getCurrentPathname);
  const [isOpenFailed, setIsOpenFailed] = useState(false);
  const cancelFallbackRef = useRef<(() => void) | undefined>(undefined);
  const hasLoggedShowRef = useRef(false);

  const isVisible =
    isBannerPlatform &&
    !isDismissed &&
    !isWebOpenInAppBannerExcludedPath(pathname);

  // react-navigation updates the URL after the state change it reports.
  useOnRouterChange(() => {
    setTimeout(() => {
      setPathname(getCurrentPathname());
      if (platformEnv.isWeb && !platformEnv.isWebEmbed) {
        syncSmartAppBannerArgument(buildCurrentPageDeepLink());
      }
    });
  });

  useEffect(() => {
    if (isVisible && !hasLoggedShowRef.current) {
      hasLoggedShowRef.current = true;
      defaultLogger.app.page.webOpenInAppBanner({ action: 'show' });
    }
  }, [isVisible]);

  useEffect(() => () => cancelFallbackRef.current?.(), []);

  const handleOpen = useCallback(() => {
    defaultLogger.app.page.webOpenInAppBanner({ action: 'open' });
    cancelFallbackRef.current?.();
    cancelFallbackRef.current = scheduleDeepLinkFallbackHint({
      onFallback: () => {
        cancelFallbackRef.current = undefined;
        setIsOpenFailed(true);
        defaultLogger.app.page.webOpenInAppBanner({ action: 'openFailed' });
      },
    });
    openAppViaDeepLink(buildCurrentPageDeepLink());
  }, []);

  const handleDownload = useCallback(() => {
    defaultLogger.app.page.webOpenInAppBanner({ action: 'download' });
    redirectToStore();
  }, []);

  const handleDismiss = useCallback(() => {
    defaultLogger.app.page.webOpenInAppBanner({ action: 'dismiss' });
    cancelFallbackRef.current?.();
    markWebOpenInAppBannerDismissed();
    setIsDismissed(true);
  }, []);

  if (!isVisible) {
    return null;
  }

  return (
    <Stack
      flexShrink={0}
      bg="$bgSubdued"
      borderTopWidth="$px"
      borderTopColor="$borderSubdued"
      zIndex={isMobileLayout ? 100_000 : undefined}
      $platform-web={isMobileLayout ? BANNER_WEB_STYLE : undefined}
      testID="web-open-in-app-banner"
    >
      <XStack
        width="100%"
        maxWidth={isMobileLayout ? undefined : 560}
        minHeight={52}
        alignSelf="center"
        pr="$3"
        gap="$2"
        alignItems="center"
      >
        <IconButton
          variant="tertiary"
          size="small"
          m="$0"
          minWidth={44}
          minHeight={44}
          flexShrink={0}
          icon="CrossedSmallOutline"
          iconSize="$4"
          accessibilityLabel={intl.formatMessage({
            id: ETranslations.global_close,
          })}
          hotKey
          onPress={handleDismiss}
          testID="web-open-in-app-banner-close"
        />
        {!isOpenFailed ? (
          <Image source={Logo} size="$7" borderRadius="$2" flexShrink={0} />
        ) : null}
        <SizableText
          size={isOpenFailed ? '$bodySm' : '$bodySmMedium'}
          flex={1}
          minWidth={0}
          color={isOpenFailed ? '$textSubdued' : '$text'}
        >
          {isOpenFailed
            ? intl.formatMessage({
                id: ETranslations.referral_web_landing_app_open_hint,
              })
            : 'OneKey'}
        </SizableText>
        <Button
          variant="tertiary"
          size="small"
          mx="$0"
          my="$0"
          pl="$0"
          pr="$0"
          minWidth={60}
          maxWidth="58%"
          minHeight={44}
          flexShrink={0}
          childrenAsText={false}
          onPress={isOpenFailed ? handleDownload : handleOpen}
          testID={
            isOpenFailed
              ? 'web-open-in-app-banner-download'
              : 'web-open-in-app-banner-open'
          }
        >
          <XStack
            minHeight={30}
            flexShrink={1}
            alignItems="center"
            justifyContent="center"
            px="$3"
            borderRadius="$full"
            bg={isOpenFailed ? '$bgPrimary' : '$bgStrong'}
          >
            <SizableText
              size="$bodySmMedium"
              color={isOpenFailed ? '$textInverse' : '$text'}
              textAlign="center"
            >
              {intl.formatMessage({
                id: isOpenFailed
                  ? ETranslations.global_download_app
                  : ETranslations.open_in_mobile_app,
              })}
            </SizableText>
          </XStack>
        </Button>
      </XStack>
    </Stack>
  );
}
