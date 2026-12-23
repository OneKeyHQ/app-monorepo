import { useCallback, useState } from 'react';

import { Toast, useClipboard } from '@onekeyhq/components';
import { getAppleAdsAttributionDebugInfo } from '@onekeyhq/shared/src/modules/InstallAttribution/appleAds';

import { SectionPressItem } from '../SectionPressItem';

export function AppleAdsToken() {
  const { copyText } = useClipboard();
  const [subtitle, setSubtitle] = useState(
    'Tap to fetch and copy iOS AdServices attribution token',
  );
  const [loading, setLoading] = useState(false);

  const handlePress = useCallback(async () => {
    if (loading) {
      return;
    }
    setLoading(true);
    try {
      const info = await getAppleAdsAttributionDebugInfo();
      const summary = [
        `installer=${info.installer ?? 'unknown'}`,
        `installedAt=${info.installedAt ?? 'n/a'}`,
        `reported=${String(info.reported)}`,
        `len=${info.token?.length ?? 0}`,
      ].join(', ');
      setSubtitle(summary);
      if (!info.token) {
        Toast.error({
          title: 'Apple Ads Token is empty',
          message: summary,
        });
        return;
      }
      copyText(info.token, undefined, false);
      Toast.success({
        title: 'Apple Ads Token copied',
        message: summary,
      });
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      setSubtitle(`Error: ${message}`);
      Toast.error({
        title: 'Failed to get Apple Ads Token',
        message,
      });
    } finally {
      setLoading(false);
    }
  }, [copyText, loading]);

  return (
    <SectionPressItem
      icon="Copy1Outline"
      title={loading ? 'Fetching Apple Ads Token...' : 'Copy Apple Ads Token'}
      subtitle={subtitle}
      onPress={() => {
        void handlePress();
      }}
    />
  );
}
