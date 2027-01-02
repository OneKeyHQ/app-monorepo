import { type ReactNode, useCallback, useMemo, useRef } from 'react';

import { useIntl } from 'react-intl';

import {
  Dialog,
  HeaderButtonGroup,
  HeaderIconButton,
} from '@onekeyhq/components';
import useAppNavigation from '@onekeyhq/kit/src/hooks/useAppNavigation';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import { defaultLogger } from '@onekeyhq/shared/src/logger/logger';
import platformEnv from '@onekeyhq/shared/src/platformEnv';
import type { IKeylessMigrationGalleryStep } from '@onekeyhq/shared/src/routes';

import { bypassKeylessMigrationExitPreventOnce } from './KeylessMigrationExitPrevent';
import { getKeylessMigrationCopy } from './keylessSunsetCopy';
import { openKeylessMigrationGallery } from './openKeylessMigrationGallery';

export function KeylessMigrationCloseButton({
  galleryStep,
  devActions,
  onPress,
  onBeforeExit,
  onRequestExit,
}: {
  galleryStep: IKeylessMigrationGalleryStep;
  devActions?: ReactNode;
  onPress?: () => void;
  onBeforeExit?: () => Promise<void> | void;
  onRequestExit?: () => void;
}) {
  const intl = useIntl();
  const copy = useMemo(
    () => getKeylessMigrationCopy(intl.locale),
    [intl.locale],
  );
  const navigation = useAppNavigation();
  const isDialogOpenRef = useRef(false);

  const handleCloseModal = useCallback(() => {
    if (onPress) {
      onPress();
      return;
    }
    if (isDialogOpenRef.current) {
      return;
    }
    isDialogOpenRef.current = true;
    onRequestExit?.();
    Dialog.show({
      tone: 'warning',
      title: copy.exitConfirm.title,
      description: copy.exitConfirm.description,
      onConfirmText: copy.exitConfirm.continueText,
      onCancelText: intl.formatMessage({ id: ETranslations.global_quit }),
      cancelButtonProps: { variant: 'destructive' },
      disableDrag: true,
      dismissOnOverlayPress: false,
      onCancel: async (close) => {
        try {
          defaultLogger.wallet.keylessMigration.flowExitedByUser({
            stepOrPhase: 'headerClose',
          });
          await onBeforeExit?.();
          isDialogOpenRef.current = false;
          bypassKeylessMigrationExitPreventOnce();
          navigation.popStack();
        } finally {
          await close?.();
        }
      },
      onClose: () => {
        isDialogOpenRef.current = false;
      },
    });
  }, [
    copy.exitConfirm,
    intl,
    navigation,
    onBeforeExit,
    onPress,
    onRequestExit,
  ]);

  const closeButton = (
    <HeaderIconButton
      icon="CrossedLargeOutline"
      testID="keyless-migration-header-close-btn"
      onPress={handleCloseModal}
    />
  );
  if (!platformEnv.isLocalDevelopmentBuild) return closeButton;

  return (
    <HeaderButtonGroup>
      {devActions}
      <HeaderIconButton
        icon="LabOutline"
        // Keep the trigger mounted if the first click lands during tooltip loading.
        render={<button type="button" aria-label="Gallery" title="Gallery" />}
        accessibilityLabel="Gallery"
        testID="keyless-migration-header-gallery-btn"
        onPress={() => {
          onRequestExit?.();
          openKeylessMigrationGallery(galleryStep);
        }}
      />
      {closeButton}
    </HeaderButtonGroup>
  );
}
