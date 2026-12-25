import { useMemo } from 'react';

import { useIntl } from 'react-intl';

import { Notice, YStack } from '@onekeyhq/components';
import { useThemeVariant } from '@onekeyhq/kit/src/hooks/useThemeVariant';
import { usePerpsCommonConfigPersistAtom } from '@onekeyhq/kit-bg/src/states/jotai/atoms';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import { travelModeManager } from '@onekeyhq/shared/src/travelMode';
import {
  openUrlExternal,
  openUrlInApp,
} from '@onekeyhq/shared/src/utils/openUrlUtils';
import { EQRCodeHandlerNames } from '@onekeyhq/shared/types/qrCode';

import useParseQRCodeLazy from '../../ScanQrCode/hooks/useParseQRCodeLazy';
import { useFocusFrozenValue } from '../hooks/useFocusFrozenValue';

export function PerpTips() {
  const intl = useIntl();
  const themeVariant = useThemeVariant();
  const [{ perpConfigCommon }, setPerpsCommonConfigPersistAtom] =
    usePerpsCommonConfigPersistAtom();
  // A refresh landing mid-visit would push the trading area around, so a new or
  // removed banner waits for the next visit.
  const perpBannerConfig = useFocusFrozenValue(
    perpConfigCommon?.perpBannerConfig,
  );
  const parseQRCode = useParseQRCodeLazy();

  const action = useMemo(() => {
    const { href, hrefType, useSystemBrowser } = perpBannerConfig ?? {
      href: '',
      hrefType: '',
      useSystemBrowser: false,
    };
    if (!href || !hrefType) {
      return undefined;
    }

    return {
      primary: intl.formatMessage({ id: ETranslations.global_learn_more }),
      onPrimaryPress: () => {
        if (href) {
          if (hrefType === 'external') {
            if (useSystemBrowser) {
              // The backend flag promises the OS browser, not the in-app one.
              openUrlExternal(href, { useSystemBrowser: true });
            } else {
              openUrlInApp(href);
            }
          } else {
            void parseQRCode.parse(href, {
              handlers: [
                EQRCodeHandlerNames.rewardCenter,
                EQRCodeHandlerNames.updatePreview,
              ],
              qrWalletScene: false,
              autoExecuteParsedAction: true,
              defaultHandler: openUrlExternal,
            });
          }
        }
      },
    };
  }, [intl, parseQRCode, perpBannerConfig]);

  if (
    travelModeManager.getRuntimeEnvironmentSync().profile.kind ===
      'travel-mode' ||
    !perpBannerConfig ||
    perpConfigCommon?.perpBannerClosedIds?.includes(perpBannerConfig.id)
  ) {
    return null;
  }

  const handleClose = () => {
    if (perpBannerConfig.id) {
      void setPerpsCommonConfigPersistAtom((prev) => ({
        ...prev,
        perpConfigCommon: {
          ...prev.perpConfigCommon,
          perpBannerClosedIds: [perpBannerConfig.id],
        },
      }));
    }
  };

  return (
    <YStack>
      <Notice
        // Notice remembers being closed; the next banner must not inherit it.
        key={perpBannerConfig.id}
        type="info"
        fullBleed
        subdued={themeVariant === 'light'}
        title={perpBannerConfig.title}
        description={perpBannerConfig.description}
        action={action}
        onClose={perpBannerConfig.canClose ? handleClose : undefined}
      />
    </YStack>
  );
}
