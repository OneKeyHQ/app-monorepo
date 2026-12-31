import { useEffect, useMemo, useReducer } from 'react';

import { useIntl } from 'react-intl';

import { useHandleAppStateActive } from '@onekeyhq/kit/src/hooks/useHandleAppStateActive';
import {
  KEYLESS_SUNSET_DAY_MS,
  getKeylessSunsetCopy,
} from '@onekeyhq/kit/src/views/KeylessMigration/keylessSunsetCopy';
import {
  useDevSettingsPersistAtom,
  useSettingsPersistAtom,
} from '@onekeyhq/kit-bg/src/states/jotai/atoms';
import {
  isKeylessSunset,
  resolveKeylessSunsetConfig,
} from '@onekeyhq/kit-bg/src/utils/keylessSunset';
import platformEnv from '@onekeyhq/shared/src/platformEnv';
import accountUtils from '@onekeyhq/shared/src/utils/accountUtils';
import { EKeylessSunsetPhase } from '@onekeyhq/shared/types/setting';

export function useKeylessSunset() {
  const [settings] = useSettingsPersistAtom();
  const [devSettings] = useDevSettingsPersistAtom();
  const { phase, sunsetTimestamp } = resolveKeylessSunsetConfig(
    settings?.keylessSunsetConfig,
    devSettings,
  );
  const supported = !platformEnv.isNativeIOSMacCatalyst;
  return {
    phase,
    sunsetTimestamp,
    isSunset: isKeylessSunset(phase),
    canCreate: supported && phase === EKeylessSunsetPhase.Active,
    canRecover:
      supported &&
      (phase === EKeylessSunsetPhase.Active ||
        phase === EKeylessSunsetPhase.RecoveryOnly),
  };
}

export function useKeylessSunsetNotice(walletId?: string, isKeyless?: boolean) {
  const { locale } = useIntl();
  const { phase, sunsetTimestamp, isSunset } = useKeylessSunset();
  const visible =
    isSunset && (isKeyless || accountUtils.isKeylessWallet({ walletId }));
  const deadline =
    visible && phase === EKeylessSunsetPhase.RecoveryOnly
      ? sunsetTimestamp
      : undefined;
  const [, refresh] = useReducer((value: number) => value + 1, 0);
  const now = deadline ? Date.now() : undefined;
  useHandleAppStateActive(deadline ? refresh : undefined);
  useEffect(() => {
    if (!deadline || now === undefined || deadline <= now) return;
    const delay =
      (deadline - now) % KEYLESS_SUNSET_DAY_MS || KEYLESS_SUNSET_DAY_MS;
    const timer = setTimeout(refresh, Math.max(0, now + delay - Date.now()));
    return () => clearTimeout(timer);
  }, [deadline, now]);
  return useMemo(
    () =>
      visible
        ? getKeylessSunsetCopy({ locale, phase, sunsetTimestamp, now })
        : undefined,
    [visible, locale, phase, sunsetTimestamp, now],
  );
}
