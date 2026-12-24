import { useMemo, useState } from 'react';

import { useIntl } from 'react-intl';

import { Image, Page, SizableText, YStack } from '@onekeyhq/components';
import { useDownloadPackage } from '@onekeyhq/kit/src/components/AppUpdate';
import { useAppUpdatePersistAtom } from '@onekeyhq/kit-bg/src/states/jotai/atoms';
import { updateIntent } from '@onekeyhq/shared/src/appUpdate';
import { Machine } from '@onekeyhq/shared/src/appUpdate/formal/generated/UpdatePolicyDecisions';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import platformEnv from '@onekeyhq/shared/src/platformEnv';

export default function ManualInstall() {
  const intl = useIntl();
  const [update] = useAppUpdatePersistAtom();
  // The release and its verified receipt stay pinned. A refresh can rotate
  // the delivery URL without changing the artifact that this page owns.
  const [captured] = useState(() => update);

  const { manualInstallPackage } = useDownloadPackage();
  const footer = Machine.flow(
    'GuardRevision',
    {
      same:
        captured.status === update.status &&
        updateIntent(captured) === updateIntent(update),
    },
    {
      Commit: () => ({
        onConfirm: () =>
          manualInstallPackage({
            ...captured,
            downloadUrl: update.downloadUrl,
          }),
      }),
      Discard: () => ({
        confirmButtonProps: { disabled: true },
        onConfirm: () => undefined,
      }),
    },
  );

  const descTranslationId = useMemo(() => {
    if (platformEnv.isDesktopLinux) {
      return ETranslations.update_update_incomplete_desc_linux;
    }
    if (platformEnv.isDesktopWin) {
      return ETranslations.update_update_incomplete_desc_windows;
    }
    return ETranslations.update_update_incomplete_desc;
  }, []);

  const image = useMemo(() => {
    if (platformEnv.isDesktopLinux) {
      return null;
    }

    if (platformEnv.isDesktopMac) {
      return (
        <Image
          h="$96"
          source={require('@onekeyhq/kit/assets/manual_install_mac.png')}
        />
      );
    }
    return (
      <Image
        h="$100"
        mt="$5"
        source={require('@onekeyhq/kit/assets/manual_install_win.png')}
      />
    );
  }, []);
  return (
    <Page scrollEnabled>
      <Page.Header
        title={intl.formatMessage({
          id: ETranslations.update_update_incomplete_title,
        })}
      />
      <Page.Body>
        <YStack px="$5" gap="$3">
          <SizableText size="$bodyMd">
            {intl.formatMessage({
              id: descTranslationId,
            })}
          </SizableText>
          {image}
          {platformEnv.isDesktopMac ? (
            <SizableText size="$bodyMd" color="$textSubdued">
              {intl.formatMessage({
                id: ETranslations.update_update_incomplete_footnote,
              })}
            </SizableText>
          ) : null}
        </YStack>
      </Page.Body>
      <Page.Footer
        onConfirmText={intl.formatMessage({
          id: ETranslations.update_manual_update,
        })}
        {...footer}
      />
    </Page>
  );
}
