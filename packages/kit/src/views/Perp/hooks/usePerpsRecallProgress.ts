import { useCallback, useEffect, useState } from 'react';

import { useIntl } from 'react-intl';

import { onVisibilityStateChange } from '@onekeyhq/components';
import backgroundApiProxy from '@onekeyhq/kit/src/background/instance/backgroundApiProxy';
import { usePromiseResult } from '@onekeyhq/kit/src/hooks/usePromiseResult';
import {
  useDevSettingsPersistAtom,
  usePerpsActiveAccountAtom,
  usePerpsRecallProgressAtom,
  useSettingsPersistAtom,
} from '@onekeyhq/kit-bg/src/states/jotai/atoms';
import accountUtils from '@onekeyhq/shared/src/utils/accountUtils';
import timerUtils from '@onekeyhq/shared/src/utils/timerUtils';

export function usePerpsRecallProgress() {
  const { locale } = useIntl();
  const [{ instanceId }] = useSettingsPersistAtom();
  const [devSettings] = useDevSettingsPersistAtom();
  const [activeAccount] = usePerpsActiveAccountAtom();
  const isWatchingAccount = accountUtils.isWatchingAccount({
    accountId: activeAccount.accountId ?? '',
  });
  const [snapshot] = usePerpsRecallProgressAtom();
  const { run: refresh } = usePromiseResult(
    () => backgroundApiProxy.serviceReferralCode.fetchPerpsRecallProgress(),
    // Refresh the device-scoped request when identity, locale or endpoint settings change.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [instanceId, devSettings, locale],
    {
      pollingInterval: timerUtils.getTimeDurationMs({ minute: 1 }),
      revalidateOnFocus: true,
      revalidateOnReconnect: true,
      undefinedResultIfError: true,
    },
  );
  const forceRefresh = useCallback(
    () =>
      backgroundApiProxy.serviceReferralCode.fetchPerpsRecallProgress({
        force: true,
      }),
    [],
  );

  useEffect(
    () =>
      onVisibilityStateChange((visible) => {
        if (visible) void refresh();
      }),
    [refresh],
  );

  const progress =
    !isWatchingAccount &&
    snapshot.instanceId === instanceId.trim().toLowerCase() &&
    snapshot.locale === locale.toLowerCase()
      ? snapshot.progress
      : null;
  const [now, setNow] = useState(Date.now);
  const isInvited =
    progress?.status === 'invited' || progress?.joinStatus === 'invited';
  const parsedDeadline = progress ? Date.parse(progress.deadline) : NaN;
  const parsedJoinDeadline =
    isInvited && progress?.joinDeadlineAt
      ? Date.parse(progress.joinDeadlineAt)
      : NaN;
  const deadlineCandidates = [parsedDeadline, parsedJoinDeadline].filter(
    Number.isFinite,
  );
  const deadline =
    deadlineCandidates.length > 0 ? Math.min(...deadlineCandidates) : undefined;
  useEffect(() => {
    if (deadline === undefined || deadline <= now) return;
    const timeout = setTimeout(
      () => setNow(Date.now()),
      Math.min(
        Math.max(deadline - Date.now(), 0),
        timerUtils.getTimeDurationMs({ day: 1 }),
      ),
    );
    return () => clearTimeout(timeout);
  }, [deadline, now]);

  return {
    progress,
    refresh,
    forceRefresh,
    isInvited,
    hasEnded:
      progress?.activityStatus === 'ended' ||
      (deadline !== undefined && deadline <= now),
    instanceId,
  };
}
