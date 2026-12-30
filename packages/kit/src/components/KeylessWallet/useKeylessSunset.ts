import { useMemo } from 'react';

import { useIntl } from 'react-intl';

import { getKeylessSunsetCopy } from '@onekeyhq/kit/src/views/KeylessMigration/keylessSunsetCopy';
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
  return useMemo(() => {
    if (!isSunset) return undefined;
    if (!isKeyless && !accountUtils.isKeylessWallet({ walletId }))
      return undefined;
    return getKeylessSunsetCopy({ locale, phase, sunsetTimestamp });
  }, [isKeyless, isSunset, locale, phase, sunsetTimestamp, walletId]);
}
