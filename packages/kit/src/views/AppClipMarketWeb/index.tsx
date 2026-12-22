import { useIntl } from 'react-intl';

import { Button, SizableText, YStack } from '@onekeyhq/components';
import { APP_STORE_DOWNLOAD_WEB_LINK } from '@onekeyhq/shared/src/config/appConfig';
import { ETranslations } from '@onekeyhq/shared/src/locale';

import {
  hasAppClipBannerMeta,
  isIOSSafariBrowser,
} from '../Home/utils/deepLinkLaunchUtils';

// Safari can launch the App Clip using this page's head meta. Keep its URL
// intact until the user invokes it, and offer the App Store for other browsers
// or devices where the App Clip card is unavailable.
function AppClipMarketWeb() {
  const intl = useIntl();

  return (
    <YStack
      flex={1}
      alignItems="center"
      justifyContent="center"
      gap="$4"
      p="$5"
    >
      <SizableText size="$headingLg">OneKey</SizableText>
      {isIOSSafariBrowser() && hasAppClipBannerMeta() ? (
        <SizableText textAlign="center" color="$textSubdued">
          {intl.formatMessage({
            id: ETranslations.referral_web_landing_app_clip_hint__desc,
          })}
        </SizableText>
      ) : null}
      <Button
        testID="app-clip-market-download"
        onPress={() => {
          globalThis.location.href = APP_STORE_DOWNLOAD_WEB_LINK;
        }}
      >
        {intl.formatMessage({ id: ETranslations.global_download_app })}
      </Button>
    </YStack>
  );
}

export default AppClipMarketWeb;
