import { useEffect, useSyncExternalStore } from 'react';

import { useIntl } from 'react-intl';

import {
  Button,
  IconButton,
  Image,
  SizableText,
  XStack,
  useMedia,
  useOnRouterChange,
} from '@onekeyhq/components';
import type { IStackProps } from '@onekeyhq/components';
import Logo from '@onekeyhq/kit/assets/logo_round_decorated.png';
import { useSettingsPersistAtom } from '@onekeyhq/kit-bg/src/states/jotai/atoms/settings';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import { defaultLogger } from '@onekeyhq/shared/src/logger/logger';
import { getLoggerUtmParamsFromUrl } from '@onekeyhq/shared/src/logger/utmParams';
import platformEnv from '@onekeyhq/shared/src/platformEnv';
import { generateUUID } from '@onekeyhq/shared/src/utils/miscUtils';
import type { IWebOpenAttribution } from '@onekeyhq/shared/src/utils/webOpenInAppLinkCore';
import {
  buildWebOpenInAppDeepLink,
  getWebOpenInAppUtmParams,
} from '@onekeyhq/shared/src/utils/webOpenInAppUtils';

import {
  isIOSSafariBrowser,
  openAppViaDeepLink,
  redirectToStore,
  scheduleDeepLinkFallbackHint,
} from '../../utils/deepLinkLaunchUtils';

import {
  isWebOpenInAppBannerDismissed,
  isWebOpenInAppBannerExcludedPath,
  markWebOpenInAppBannerDismissed,
  shouldShowWebOpenInAppBanner,
  syncSmartAppBannerArgument,
} from './webOpenInAppBannerUtils';

import type { IWebOpenInAppBannerProps } from '.';

// Wide layouts (tablets): a card floating in the bottom-right corner,
// clear of the desktop web footer.
const FLOATING_WEB_STYLE = {
  position: 'fixed',
  right: 16,
  bottom: platformEnv.isWebDappMode ? 56 : 16,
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

function buildCurrentPageDeepLink(attribution?: IWebOpenAttribution) {
  return buildWebOpenInAppDeepLink(globalThis.location.href, {
    landingUtmParams,
    attribution,
  });
}

function getCurrentUtmParams() {
  return getWebOpenInAppUtmParams(globalThis.location.href, landingUtmParams);
}

function getCurrentPathname() {
  return globalThis.location?.pathname ?? '';
}

interface IBannerState {
  isDismissed: boolean;
  failedAttempt?: {
    attribution: Required<IWebOpenAttribution>;
    utmParams: Record<string, string>;
  };
  pathname: string;
}

// The tab bar and the floating placements are separate instances (one per
// layout), so dismissal and the open-failed hint live here and survive a
// rotation across the breakpoint.
let bannerState: IBannerState = {
  isDismissed: isWebOpenInAppBannerDismissed(),
  pathname: getCurrentPathname(),
};
const bannerListeners = new Set<() => void>();
let cancelFallback: (() => void) | undefined;
let hasLoggedShow = false;

function setBannerState(patch: Partial<IBannerState>) {
  bannerState = { ...bannerState, ...patch };
  bannerListeners.forEach((listener) => listener());
}

function subscribeBannerState(listener: () => void) {
  bannerListeners.add(listener);
  return () => {
    bannerListeners.delete(listener);
  };
}

function getBannerState() {
  return bannerState;
}

function handleOpen(instanceId: string) {
  const attribution = { web_instance_id: instanceId, click_id: generateUUID() };
  const attempt = { attribution, utmParams: getCurrentUtmParams() };
  defaultLogger.app.page.webOpenInAppBanner({ action: 'open', ...attribution });
  cancelFallback?.();
  cancelFallback = scheduleDeepLinkFallbackHint({
    onFallback: () => {
      cancelFallback = undefined;
      setBannerState({ failedAttempt: attempt });
      defaultLogger.app.page.webOpenInAppBanner({
        action: 'openFailed',
        ...attribution,
      });
    },
  });
  openAppViaDeepLink(buildCurrentPageDeepLink(attribution), attempt);
}

// Safari owns the button. Link its document to the App without counting a tap.
let smartBannerAttribution: IWebOpenAttribution | undefined;
function syncSmartBanner(instanceId: string) {
  if (
    isIOSSafariBrowser() &&
    !isWebOpenInAppBannerExcludedPath(getCurrentPathname())
  ) {
    const meta = globalThis.document.head.querySelector<HTMLMetaElement>(
      'meta[name="apple-itunes-app"][content*="app-argument="]',
    );
    if (meta && smartBannerAttribution?.web_instance_id !== instanceId) {
      smartBannerAttribution = {
        click_id: meta.dataset.clickId || generateUUID(),
        web_instance_id: instanceId,
      };
      defaultLogger.app.page.webOpenInAppBanner({
        action: 'smartBannerReady',
        ...smartBannerAttribution,
      });
    }
  }
  syncSmartAppBannerArgument(buildCurrentPageDeepLink(smartBannerAttribution));
}

function handleDownload(attempt: NonNullable<IBannerState['failedAttempt']>) {
  defaultLogger.app.page.webOpenInAppBanner({
    action: 'download',
    ...attempt.attribution,
  });
  redirectToStore(attempt);
}

function handleDismiss() {
  defaultLogger.app.page.webOpenInAppBanner({ action: 'dismiss' });
  cancelFallback?.();
  cancelFallback = undefined;
  markWebOpenInAppBannerDismissed();
  setBannerState({ isDismissed: true });
}

/**
 * Mobile web "open in App" banner (OK-65687). Opens the installed App on the
 * current page with the page's utm_* params, which the App reports against
 * its own instance id. iOS Safari uses the Smart App Banner instead; this
 * component only keeps that banner's app-argument on the current page.
 *
 * Narrow layouts render the `tabBar` placement inside the mobile bottom tab
 * bar, so it takes space from the screens instead of covering them. Wide
 * layouts render the `floating` placement, which also owns the route sync.
 */
export function WebOpenInAppBanner({ placement }: IWebOpenInAppBannerProps) {
  const intl = useIntl();
  const [{ instanceId }] = useSettingsPersistAtom();
  const { md: isMobileLayout } = useMedia();
  const { isDismissed, failedAttempt, pathname } = useSyncExternalStore(
    subscribeBannerState,
    getBannerState,
  );
  const isFloating = placement === 'floating';

  const isVisible =
    isBannerPlatform &&
    isFloating !== isMobileLayout &&
    !isDismissed &&
    !isWebOpenInAppBannerExcludedPath(pathname);

  // react-navigation updates the URL after the state change it reports.
  useOnRouterChange(() => {
    if (!isFloating) {
      return;
    }
    setTimeout(() => {
      setBannerState({ pathname: getCurrentPathname() });
      if (platformEnv.isWeb && !platformEnv.isWebEmbed) {
        syncSmartBanner(instanceId);
      }
    });
  });

  useEffect(() => {
    if (
      isFloating &&
      platformEnv.isWeb &&
      !platformEnv.isWebEmbed &&
      isIOSSafariBrowser()
    ) {
      syncSmartBanner(instanceId);
    }
  }, [instanceId, isFloating]);

  useEffect(() => {
    if (isVisible && !hasLoggedShow) {
      hasLoggedShow = true;
      defaultLogger.app.page.webOpenInAppBanner({ action: 'show' });
    }
  }, [isVisible]);

  useEffect(() => {
    if (!isFloating) {
      return;
    }
    return () => {
      cancelFallback?.();
      cancelFallback = undefined;
    };
  }, [isFloating]);

  if (!isVisible) {
    return null;
  }

  const closeButton = (
    <IconButton
      variant="tertiary"
      size="small"
      icon="CrossedSmallOutline"
      aria-label={intl.formatMessage({ id: ETranslations.global_close })}
      hotKey
      onPress={handleDismiss}
      testID="web-open-in-app-banner-close"
    />
  );
  const actionButton = failedAttempt ? (
    <Button
      size="small"
      variant="primary"
      flexShrink={0}
      onPress={() => handleDownload(failedAttempt)}
      testID="web-open-in-app-banner-download"
    >
      {intl.formatMessage({ id: ETranslations.global_download_app })}
    </Button>
  ) : (
    <Button
      size="small"
      variant="secondary"
      flexShrink={0}
      onPress={() => handleOpen(instanceId)}
      testID="web-open-in-app-banner-open"
    >
      {intl.formatMessage({ id: ETranslations.open_in_mobile_app })}
    </Button>
  );
  const title = (
    <SizableText
      flex={1}
      minWidth={0}
      size={failedAttempt ? '$bodySm' : '$bodyMdMedium'}
      color={failedAttempt ? '$textSubdued' : '$text'}
      numberOfLines={2}
    >
      {failedAttempt
        ? intl.formatMessage({
            id: ETranslations.referral_web_landing_app_open_hint,
          })
        : 'OneKey'}
    </SizableText>
  );

  if (isMobileLayout) {
    return (
      <XStack
        minHeight={52}
        pl="$1"
        pr="$3"
        gap="$2"
        alignItems="center"
        bg="$bgSubdued"
        borderBottomWidth="$px"
        borderBottomColor="$borderSubdued"
        testID="web-open-in-app-banner"
      >
        {closeButton}
        <Image source={Logo} size="$7" borderRadius="$2" flexShrink={0} />
        {title}
        {actionButton}
      </XStack>
    );
  }

  return (
    <XStack
      width={360}
      py="$3"
      pl="$3"
      pr="$2"
      gap="$3"
      alignItems="center"
      bg="$bg"
      borderRadius="$4"
      borderCurve="continuous"
      borderWidth="$px"
      borderColor="$borderSubdued"
      elevation={10}
      zIndex={100_000}
      $platform-web={FLOATING_WEB_STYLE}
      testID="web-open-in-app-banner"
    >
      <Image source={Logo} size="$10" borderRadius="$3" flexShrink={0} />
      {title}
      {actionButton}
      {closeButton}
    </XStack>
  );
}
