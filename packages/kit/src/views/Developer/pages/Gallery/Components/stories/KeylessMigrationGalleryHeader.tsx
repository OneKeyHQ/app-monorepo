import { useMemo } from 'react';

import { useIntl } from 'react-intl';

import {
  Dialog,
  HeaderIconButton,
  SizableText,
  XStack,
} from '@onekeyhq/components';
import { DESKTOP_MODE_UI_HEADER_HEIGHT } from '@onekeyhq/components/src/utils/sidebar';
import type { IKeylessMigrationScanningContentProps } from '@onekeyhq/kit/src/views/KeylessMigration/components/KeylessMigrationScanningContent';
import { getKeylessMigrationCopy } from '@onekeyhq/kit/src/views/KeylessMigration/keylessSunsetCopy';
import { getTransferCopy } from '@onekeyhq/kit/src/views/KeylessMigration/transfer/transferCopy';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import type { IKeylessMigrationGalleryStep as IStep } from '@onekeyhq/shared/src/routes';
import { EKeylessMigrationPhase as Phase } from '@onekeyhq/shared/types/keylessMigration';

// The real flow replaces address creation with scanning and estimates with progress.
// The gallery's Prev/Next controls still visit each individual example.
const BACK_TO: Record<IStep, IStep | undefined> = {
  step1: undefined,
  step2: 'step1',
  step3: 'step2',
  step4: 'step3',
  step5: 'step4',
  step6a: 'step4',
  step6b: 'step6a',
  step7: 'step6b',
  step8: 'step6b',
};

export function KeylessMigrationGalleryHeader({
  step,
  scan,
  addressReview,
  estimating,
  funding,
  phase,
  onBack,
  onReturnToReview,
  onPause,
}: {
  step: IStep;
  scan: IKeylessMigrationScanningContentProps;
  addressReview: boolean;
  estimating: boolean;
  funding: boolean;
  phase: Phase;
  onBack: (step: IStep) => void;
  onReturnToReview: () => void;
  onPause: () => void;
}) {
  const intl = useIntl();
  const copy = useMemo(
    () => getKeylessMigrationCopy(intl.locale),
    [intl.locale],
  );
  const labels = useMemo(() => getTransferCopy(intl.locale), [intl.locale]);
  const scanning = scan.stage === 'scanning' || scan.stage === 'stopping';
  const executing =
    phase === Phase.Ready || phase === Phase.Idle || phase === Phase.Executing;
  let scanTitle = copy.step5.title;
  if (scanning) scanTitle = copy.step5.scanning;
  else if (scan.stage === 'stopped') scanTitle = copy.step5.stopped;
  else if (scan.foundAssetCount && !scan.failedScans.length)
    scanTitle = copy.step5.completed;
  const transferTitle = executing ? labels.executing : labels.result;
  const titles = {
    step1: copy.step1.title,
    step2: copy.step2.title,
    step3: copy.step3.title,
    step4: copy.step4.title,
    step5: addressReview
      ? copy.addressSetup.reviewTitle
      : copy.addressSetup.title,
    step6a: scanTitle,
    step6b: copy.preview.title,
    step7: estimating ? labels.estimating : labels.ready,
    step8: phase === Phase.Paused ? labels.paused : transferTitle,
  };
  const previous = BACK_TO[step];
  const back = () => {
    if (funding) {
      onReturnToReview();
      return;
    }
    if (!previous) return;
    if (
      (step === 'step6a' && scanning) ||
      (step === 'step8' && (executing || phase === Phase.Paused))
    ) {
      if (step === 'step8' && executing) onPause();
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
          await close?.();
          onBack(previous);
        },
      });
      return;
    }
    onBack(previous);
  };
  return (
    <XStack
      px="$5"
      gap="$3"
      minHeight={DESKTOP_MODE_UI_HEADER_HEIGHT}
      alignItems="center"
    >
      {previous ? (
        <HeaderIconButton
          testID={funding ? 'migration-funding-back' : 'gallery-preview-back'}
          accessibilityLabel={
            funding
              ? labels.returnToReview
              : intl.formatMessage({ id: ETranslations.global_back })
          }
          icon="ChevronLeftOutline"
          onPress={back}
        />
      ) : null}
      <SizableText
        testID="gallery-preview-title"
        flex={1}
        size="$headingLg"
        numberOfLines={1}
      >
        {funding ? labels.fundingTitle : titles[step]}
      </SizableText>
    </XStack>
  );
}
