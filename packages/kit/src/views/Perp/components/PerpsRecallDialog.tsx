import { useRef, useState } from 'react';

import { useIsFocused } from '@react-navigation/core';
import { type IntlShape, useIntl } from 'react-intl';

import {
  Button,
  Dialog,
  NATIVE_HIT_SLOP,
  SizableText,
  Stack,
  Toast,
  useDialogInstance,
  useMedia,
} from '@onekeyhq/components';
import backgroundApiProxy from '@onekeyhq/kit/src/background/instance/backgroundApiProxy';
import { useOneKeyAuth } from '@onekeyhq/kit/src/components/OneKeyAuth/useOneKeyAuth';
import { useVisibleImpression } from '@onekeyhq/kit/src/hooks/useVisibleImpression';
import { PrimeLoginDialogCancelError } from '@onekeyhq/shared/src/errors';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import { defaultLogger } from '@onekeyhq/shared/src/logger/logger';
import {
  type IPerpRecallEntrySource,
  getPerpRecallEventParams,
} from '@onekeyhq/shared/src/logger/scopes/perp/scenes/recall';
import platformEnv from '@onekeyhq/shared/src/platformEnv';
import type {
  IPerpsRecallConfirmRejectReason,
  IPerpsRecallProgress,
} from '@onekeyhq/shared/src/referralCode/recall';

import { usePerpsRecallEntry } from '../hooks/usePerpsRecallEntry';
import { usePerpsRecallProgress } from '../hooks/usePerpsRecallProgress';

import { openGuideUrl } from './Guide/perpGuideData';
import { PerpsRecallActivityIcon } from './PerpsRecallActivityIcon';
import { PerpsRecallProgressCard } from './PerpsRecallProgressCard';

type IPerpsRecallDialogProps = {
  entrySource: IPerpRecallEntrySource;
  activityId: string;
  instanceId: string;
};

const UNAVAILABLE_REJECT_REASONS = new Set<IPerpsRecallConfirmRejectReason>([
  'activity_not_found',
  'activity_not_started',
  'activity_ended',
  'activity_finalized',
  'participant_not_found',
  'pre_start_traded',
  'traded_unjoined_24h',
  'activity_ended_unjoined',
  'join_window_expired',
  'participant_hidden',
  'master_settled',
]);

function resolveConfirmRejectToastMessage(
  intl: IntlShape,
  reason: IPerpsRecallConfirmRejectReason,
): string {
  if (UNAVAILABLE_REJECT_REASONS.has(reason)) {
    return intl.formatMessage({
      id: ETranslations.perps_recall_unavailable__msg,
    });
  }
  if (reason === 'app_version_too_low') {
    return intl.formatMessage({
      id: ETranslations.global_update_to_continue_desc_fallback,
    });
  }
  if (reason === 'already_joined_other_account') {
    return intl.formatMessage({
      id: ETranslations.oauth_account_already_linked__title,
    });
  }
  if (reason === 'transient_error') {
    return intl.formatMessage({
      id: ETranslations.global_network_error,
    });
  }
  return intl.formatMessage({
    id: ETranslations.device_stage_generic_error__title,
  });
}

export function getPerpsRecallDialogTitle(
  intl: IntlShape,
  progress?: Pick<IPerpsRecallProgress, 'copy'> | null,
): string {
  return (
    progress?.copy?.activityName?.trim() ||
    intl.formatMessage({ id: ETranslations.perps_recall__title })
  );
}

export function PerpsRecallDialogContent({
  entrySource,
  activityId,
  instanceId,
}: IPerpsRecallDialogProps) {
  const intl = useIntl();
  const recall = usePerpsRecallProgress();
  const { close } = useDialogInstance();
  const { gtMd } = useMedia();
  const { isLoggedIn, loginOneKeyId } = useOneKeyAuth();
  const [isConfirming, setIsConfirming] = useState(false);
  const [mergedNotice, setMergedNotice] = useState<string | null>(null);
  const confirmingRef = useRef(false);
  const progress =
    recall.instanceId === instanceId &&
    recall.progress?.activityId === activityId
      ? recall.progress
      : null;
  const params =
    progress &&
    getPerpRecallEventParams(
      progress,
      entrySource,
      gtMd && !platformEnv.isNative ? 'wide' : 'compact',
    );
  const seen = useRef(new Set<string>()).current;
  const impressionRef = useVisibleImpression({
    impressionKey: params?.activityId,
    seen,
    onShown: () => {
      if (params) defaultLogger.perp.recall.perpRecallDetailShown(params);
    },
  });
  if (!progress || !params) {
    return (
      <SizableText color="$textSubdued">
        {intl.formatMessage({
          id: ETranslations.perps_recall_unavailable__msg,
        })}
      </SizableText>
    );
  }

  const { blogUrl } = progress;
  const onOpenHelp = async () => {
    if (!blogUrl) return;
    defaultLogger.perp.recall.perpRecallHelpClicked(params);
    if (platformEnv.isNative || platformEnv.isDesktop) {
      await close();
    } else {
      // Open the browser tab while the click still has user activation.
      void close();
    }
    openGuideUrl(blogUrl);
  };

  const onConfirm = async () => {
    if (confirmingRef.current) return;
    confirmingRef.current = true;
    setIsConfirming(true);
    try {
      const primeLoggedIn = await backgroundApiProxy.servicePrime.isLoggedIn();
      if (!primeLoggedIn) {
        try {
          await loginOneKeyId({ toOneKeyIdPageOnLoginSuccess: false });
        } catch (error) {
          if (error instanceof PrimeLoginDialogCancelError) {
            return;
          }
          throw error;
        }
        const signedInAfterDialog =
          await backgroundApiProxy.servicePrime.isLoggedIn();
        if (!signedInAfterDialog) {
          return;
        }
      }

      const result =
        await backgroundApiProxy.serviceReferralCode.confirmPerpsRecall({
          activityId: progress.activityId,
        });
      if (result.ok) {
        if (result.outcome === 'merged') {
          const hint = progress.copy?.addressMergedHint?.trim() || null;
          setMergedNotice(hint);
          if (hint) {
            Toast.message({ title: hint });
          }
        }
        return;
      }
      Toast.error({
        title: resolveConfirmRejectToastMessage(intl, result.reason),
      });
    } catch (error) {
      // BackgroundApiProxyBase.callBackground already schedules Toast display for errors
      // flagged with `autoToast: true` (including Prime auth/device-limit errors serialized
      // across Native IPC boundaries where `instanceof` would not survive).
      if ((error as { autoToast?: boolean } | null)?.autoToast === true) {
        return;
      }
      Toast.error({
        title: intl.formatMessage({ id: ETranslations.global_network_error }),
      });
    } finally {
      confirmingRef.current = false;
      setIsConfirming(false);
    }
  };

  return (
    <PerpsRecallProgressCard
      impressionRef={impressionRef}
      progress={progress}
      hasEnded={recall.hasEnded}
      isLoggedIn={Boolean(isLoggedIn)}
      isConfirming={isConfirming}
      mergedNotice={mergedNotice}
      onConfirm={onConfirm}
      onOpenHelp={onOpenHelp}
    />
  );
}

export function showPerpsRecallDialog({
  intl,
  title,
  ...props
}: IPerpsRecallDialogProps & { intl: IntlShape; title?: string }) {
  return Dialog.show({
    title:
      title?.trim() ||
      intl.formatMessage({
        id: ETranslations.perps_recall__title,
      }),
    showFooter: false,
    contentContainerProps: {
      pb: platformEnv.isNative ? '$2' : '$5',
      $md: { pb: '$2' },
    },
    renderContent: <PerpsRecallDialogContent {...props} />,
  });
}

export function PerpsRecallAction() {
  const intl = useIntl();
  const { progress, instanceId, refresh } = usePerpsRecallProgress();
  const isFocused = useIsFocused();
  const tracking = usePerpsRecallEntry({
    progress,
    instanceId,
    entrySource: 'headerIcon',
    enabled: isFocused,
  });
  if (!progress) return null;
  const dialogTitle = getPerpsRecallDialogTitle(intl, progress);

  return (
    <Stack
      ref={tracking.impressionRef}
      collapsable={false}
      w="$5"
      h="$5"
      alignItems="center"
      justifyContent="center"
    >
      <Button
        testID="perp-mobile-activity-center"
        size="small"
        variant="tertiary"
        childrenAsText={false}
        px="$1"
        py="$1"
        mx={-5}
        my={-5}
        hitSlop={NATIVE_HIT_SLOP}
        accessibilityLabel={dialogTitle}
        onPress={() => {
          tracking.trackClick();
          void refresh();
          showPerpsRecallDialog({
            intl,
            title: dialogTitle,
            activityId: progress.activityId,
            entrySource: 'headerIcon',
            instanceId,
          });
        }}
      >
        <Stack w="$5" h="$5" alignItems="center" justifyContent="center">
          <PerpsRecallActivityIcon />
        </Stack>
      </Button>
    </Stack>
  );
}
