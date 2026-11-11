import { useCallback, useEffect, useRef, useState } from 'react';

import { Toast } from '@onekeyhq/components';
import { useDeviceStageAtom } from '@onekeyhq/kit-bg/src/states/jotai/atoms';
import {
  EAppEventBusNames,
  appEventBus,
} from '@onekeyhq/shared/src/eventBus/appEventBus';
import { ETranslations } from '@onekeyhq/shared/src/locale';

import type { ISignGuardFinding } from './signGuardFinding';
import type { IntlShape } from 'react-intl';

// The button waits this long for SignGuard; past it, it confirms as usual and the check carries on.
export const SIGN_GUARD_CHECK_LIMIT_MS = 1500;
// A check that ends sooner never shows its light on the shield.
export const SIGN_GUARD_LIGHT_SHOW_AFTER_MS = 300;
// A confirmed request whose check still runs waits this long for it; a finding in that time stops it.
export const SIGN_GUARD_WAIT_AFTER_TAP_MS = 2000;
// A finding that takes over a live button ignores taps this long, so a tap meant for Confirm never lands on it.
export const SIGN_GUARD_LATE_TAP_GUARD_MS = 600;

// Whether the check has run past its limit for this request. It stays passed until the request changes, so a check that
// runs again (a new fee, say) never takes the button back to waiting.
export function useSignGuardCheckLimit({
  isChecking,
  requestKey,
}: {
  isChecking: boolean;
  requestKey: string;
}) {
  const [passed, setPassed] = useState<string | undefined>(undefined);
  const isPastLimit = passed === requestKey;
  useEffect(() => {
    if (!isChecking || isPastLimit) {
      return undefined;
    }
    const timer = setTimeout(
      () => setPassed(requestKey),
      SIGN_GUARD_CHECK_LIMIT_MS,
    );
    return () => clearTimeout(timer);
  }, [isChecking, isPastLimit, requestKey]);
  return isPastLimit;
}

type ISignGuardWaitResult = {
  isStopped: boolean;
  findingKind?: ISignGuardFinding['kind'];
};

// Holds a confirmed request while SignGuard's check still runs: it resolves when the check ends or the wait is over, and
// says whether a new risk landed in that time, which stops the request.
export function useSignGuardWait({
  isEnabled,
  isChecking,
  riskKey,
  findingKind,
}: {
  isEnabled: boolean;
  isChecking: boolean;
  riskKey: string;
  findingKind?: ISignGuardFinding['kind'];
}) {
  const latest = useRef({ isChecking, riskKey, findingKind });
  const waiters = useRef(new Set<() => void>());
  useEffect(() => {
    latest.current = { isChecking, riskKey, findingKind };
    // A new risk stops the wait at once; the end of the check lets it go on.
    waiters.current.forEach((wake) => wake());
  }, [findingKind, isChecking, riskKey]);

  return useCallback(async (): Promise<ISignGuardWaitResult> => {
    if (!isEnabled || !latest.current.isChecking) {
      return { isStopped: false };
    }
    const startRiskKey = latest.current.riskKey;
    await new Promise<void>((resolve) => {
      const wake = () => {
        if (
          latest.current.isChecking &&
          latest.current.riskKey === startRiskKey
        ) {
          return;
        }
        finish();
      };
      const timer = setTimeout(() => finish(), SIGN_GUARD_WAIT_AFTER_TAP_MS);
      function finish() {
        clearTimeout(timer);
        waiters.current.delete(wake);
        resolve();
      }
      waiters.current.add(wake);
    });
    return latest.current.riskKey === startRiskKey
      ? { isStopped: false }
      : { isStopped: true, findingKind: latest.current.findingKind };
  }, [isEnabled]);
}

// On a hardware wallet a confirmed request goes on to the device once the wait is over, the check still running; a
// finding that lands while the device asks cancels the request there, as the device stage's ✕ would (S3.2). The sign
// then fails with that cancel: the returned function names the finding behind it once, and nothing otherwise, so the
// failure reads as not sent rather than as an error.
export function useSignGuardHardwareCancel({
  isEnabled,
  isSigning,
  riskKey,
  findingKind,
}: {
  isEnabled: boolean;
  // The request is with the wallet: signing, and sending.
  isSigning: boolean;
  riskKey: string;
  findingKind?: ISignGuardFinding['kind'];
}) {
  const [stage] = useDeviceStageAtom();
  const isStageOn = (stage?.step ?? 'off') !== 'off';
  const startRiskKeyRef = useRef<string | undefined>(undefined);
  const cancelledRef = useRef<ISignGuardFinding['kind'] | undefined>(undefined);
  useEffect(() => {
    if (!isEnabled || !isSigning) {
      startRiskKeyRef.current = undefined;
      return;
    }
    if (startRiskKeyRef.current === undefined) {
      // A new attempt starts from the risk it went ahead with.
      startRiskKeyRef.current = riskKey;
      cancelledRef.current = undefined;
      return;
    }
    const isNewRisk =
      riskKey !== startRiskKeyRef.current &&
      (findingKind === 'warning' || findingKind === 'critical');
    if (isNewRisk && isStageOn && !cancelledRef.current) {
      cancelledRef.current = findingKind;
      appEventBus.emit(EAppEventBusNames.DeviceStageCancelRequest, undefined);
    }
  }, [findingKind, isEnabled, isSigning, isStageOn, riskKey]);
  return useCallback(() => {
    const kind = cancelledRef.current;
    cancelledRef.current = undefined;
    return kind;
  }, []);
}

// A request a late finding stopped says so at the top for 3 s; the button already names the finding.
export function showSignGuardNotSent(
  intl: IntlShape,
  findingKind: ISignGuardFinding['kind'] | undefined,
) {
  const show = findingKind === 'critical' ? Toast.error : Toast.warning;
  show({
    title: intl.formatMessage({ id: ETranslations.sign_guard_not_sent__msg }),
    duration: 3000,
  });
}
