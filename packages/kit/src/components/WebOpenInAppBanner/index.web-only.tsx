import { useCallback, useEffect, useRef, useState } from 'react';

import { useIntl } from 'react-intl';

import {
  Button,
  Icon,
  IconButton,
  Image,
  SizableText,
  Stack,
  XStack,
  useOnRouterChange,
} from '@onekeyhq/components';
import type { IStackProps } from '@onekeyhq/components';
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
      px="$3"
      pb="$2"
      zIndex={100_000}
      pointerEvents="box-none"
      $platform-web={BANNER_WEB_STYLE}
      testID="web-open-in-app-banner"
    >
      <XStack
        pl="$3"
        pr="$1.5"
        py="$2"
        gap="$3"
        alignItems="center"
        bg="$bg"
        borderRadius="$3"
        borderCurve="continuous"
        borderWidth="$px"
        borderColor="$borderSubdued"
        elevation={10}
      >
        <XStack
          flex={1}
          minWidth={0}
          gap="$3"
          alignItems="center"
          role="button"
          cursor="pointer"
          hoverStyle={{ bg: '$bgHover' }}
          pressStyle={{ bg: '$bgActive' }}
          onPress={isOpenFailed ? handleDownload : handleOpen}
          testID="web-open-in-app-banner-open"
        >
          <Image source={Logo} size="$8" borderRadius="$2" />
          <SizableText size="$bodyMdMedium" flex={1} numberOfLines={2}>
            {intl.formatMessage({
              id: isOpenFailed
                ? ETranslations.referral_web_landing_app_open_hint
                : ETranslations.open_in_mobile_app,
            })}
          </SizableText>
          {!isOpenFailed ? (
            <Icon
              name="ChevronRightSmallOutline"
              size="$5"
              color="$iconSubdued"
            />
          ) : null}
        </XStack>
        {isOpenFailed ? (
          <Button
            size="small"
            variant="primary"
            onPress={handleDownload}
            testID="web-open-in-app-banner-download"
          >
            {intl.formatMessage({ id: ETranslations.global_download_app })}
          </Button>
        ) : null}
        <IconButton
          variant="tertiary"
          size="small"
          icon="CrossedSmallOutline"
          accessibilityLabel={intl.formatMessage({
            id: ETranslations.global_close,
          })}
          hotKey
          onPress={handleDismiss}
          testID="web-open-in-app-banner-close"
        />
      </XStack>
    </Stack>
  );
}
