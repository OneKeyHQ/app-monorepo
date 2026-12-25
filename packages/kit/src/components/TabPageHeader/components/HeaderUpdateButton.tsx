import { Suspense, lazy } from 'react';

import { useIntl } from 'react-intl';

import { Button, useMedia } from '@onekeyhq/components';
import { HeaderIconButton } from '@onekeyhq/components/src/layouts/Navigation/Header';
import { useAppUpdateInfo } from '@onekeyhq/kit/src/components/AppUpdate';
import { useSettingsPersistAtom } from '@onekeyhq/kit-bg/src/states/jotai/atoms/settings';
import {
  EAppUpdateStatus,
  EUpdateFileType,
  isStoreUpdateChannel,
  isUsableUpdateDownloadUrl,
} from '@onekeyhq/shared/src/appUpdate';
import { Machine } from '@onekeyhq/shared/src/appUpdate/formal/generated/UpdatePolicyDecisions';
import { wireMode } from '@onekeyhq/shared/src/appUpdate/policy';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import platformEnv from '@onekeyhq/shared/src/platformEnv';

import { HEADER_WIDE_MEDIA_KEY } from '../headerLayout';

// The capsule is desktop-only. Loading it lazily keeps it out of the web and
// native startup graph; platformEnv is build-time folded, so those bundles drop
// the dynamic import entirely.
const LazyUpdateCapsule = platformEnv.isDesktop
  ? lazy(async () => {
      const { UpdateCapsule } = await import('./UpdateCapsule');
      return { default: UpdateCapsule };
    })
  : null;

function BasicHeaderUpdateButton() {
  const intl = useIntl();
  const [{ enableAutoDownloadAppUpdate }] = useSettingsPersistAtom();
  const {
    data,
    isNeedUpdate,
    updateFileType,
    onUpdateActionDirect,
    onViewReleaseInfo,
  } = useAppUpdateInfo(true);
  const isWideHeader = useMedia()[HEADER_WIDE_MEDIA_KEY];

  // Keep the banner mounted after the atom is cleared so first-launch success
  // remains visible for its six-second window.
  const renderCapsule = (showUpdate: boolean) => {
    if (!LazyUpdateCapsule) return null;
    return (
      <Suspense fallback={null}>
        <LazyUpdateCapsule
          data={data}
          showUpdate={showUpdate}
          onWhatsNew={onViewReleaseInfo}
        />
      </Suspense>
    );
  };
  const renderButton = () => {
    const label = intl.formatMessage({ id: ETranslations.global_update });
    if (!isWideHeader) {
      return (
        <HeaderIconButton
          testID="header-update-button"
          size="small"
          variant="accent"
          icon={data.storeUrl ? 'StoreOutline' : 'ArrowTopCircleOutline'}
          title={label}
          accessibilityLabel={label}
          hotKey
          focusVisibleStyle={{
            outlineColor: '$focusRing',
            outlineStyle: 'solid',
            outlineWidth: 2,
          }}
          mr="$3"
          onPress={onUpdateActionDirect}
        />
      );
    }
    return (
      <Button
        testID="header-update-button"
        size="small"
        variant="accent"
        icon={data.storeUrl ? 'StoreOutline' : undefined}
        mr="$3"
        onPress={onUpdateActionDirect}
      >
        {label}
      </Button>
    );
  };

  return Machine.flow(
    'HeaderSurface',
    {
      needUpdate: isNeedUpdate,
      shell: updateFileType === EUpdateFileType.appShell,
      mode: wireMode(data.updateStrategy),
      ready: data.status === EAppUpdateStatus.ready,
      done: data.status === EAppUpdateStatus.done,
      manualInstall: data.status === EAppUpdateStatus.manualInstall,
      store: isStoreUpdateChannel(data),
      // A real HTTPS URL and the known desktop placeholder are the only usable
      // download sources (desktop resolves app-shell installers via the feed).
      source: isUsableUpdateDownloadUrl(data.downloadUrl),
      autoDownload: enableAutoDownloadAppUpdate !== false,
    },
    {
      CapsuleActive: () => renderCapsule(true),
      CapsuleIdle: () => renderCapsule(false),
      Button: renderButton,
      Hidden: () => null,
    },
  );
}

export const HeaderUpdateButton = platformEnv.isDesktop
  ? BasicHeaderUpdateButton
  : () => null;
