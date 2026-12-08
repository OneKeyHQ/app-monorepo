import { useCallback, useEffect, useRef, useState } from 'react';

import { useIntl } from 'react-intl';

import { Toast } from '@onekeyhq/components';
import { ETranslations } from '@onekeyhq/shared/src/locale';

import {
  abandonEarnFunding,
  getEarnFundingAbandonCandidate,
  isEarnFundingSendLive,
} from '../../pages/EarnRouter/earnFundingRegistry';

type ICapture = {
  // Same record on a mounted surface
  isMounted: () => boolean;
  // ... and the surface's own scope has not moved on
  isCurrent: () => boolean;
};

type IDismissTarget<TCandidate> = ICapture & {
  scope: string;
  candidate: TCandidate;
};

export type IEarnUnknownSendRecovery = {
  isRechecking: boolean;
  // A recheck started here could not settle the send, it may be let go,
  // and no window has it under way
  canDismiss: boolean;
  isDismissing: boolean;
  recheck: () => Promise<void>;
  // Resolves true once the send is let go
  dismiss: () => Promise<boolean>;
};
export type IEarnFundingUnknownRecovery = IEarnUnknownSendRecovery;

/**
 * The T5 way out of a send whose outcome is unknown: Recheck runs the flow's
 * own reconcile, and only a recheck started here can offer Dismiss.
 */
export function useEarnUnknownSendRecovery<
  TCandidate extends { attemptId: string },
>({
  scope,
  recheck,
  readCandidate,
  abandon,
  isSendLive,
  capture,
}: {
  // The unknown send's scope; undefined while nothing is blocked
  scope: string | undefined;
  // The flow's own reconcile of that send
  recheck: () => Promise<unknown>;
  // What may be let go once a recheck could not settle it
  readCandidate: (scope: string) => Promise<TCandidate | undefined>;
  // Lets go of that exact attempt; resolves false when it has changed
  abandon: (scope: string, candidate: TCandidate) => Promise<boolean>;
  // Whether a window still has the send under way
  isSendLive?: (scope: string) => Promise<boolean>;
  // The surface's own currency check, captured when an action starts
  capture?: () => () => boolean;
}): IEarnUnknownSendRecovery {
  const intl = useIntl();
  const [isRechecking, setIsRechecking] = useState(false);
  const [isDismissing, setIsDismissing] = useState(false);
  const [dismissible, setDismissible] = useState<IDismissTarget<TCandidate>>();
  const generationRef = useRef(0);
  const recheckRef = useRef<{ promise?: Promise<void> } | undefined>(undefined);
  const isDismissingRef = useRef(false);
  useEffect(() => {
    generationRef.current += 1;
    recheckRef.current = undefined;
    setIsRechecking(false);
    setIsDismissing(false);
    setDismissible(undefined);
    return () => {
      generationRef.current += 1;
    };
  }, [scope]);
  const captureCurrent = useCallback((): ICapture => {
    const generation = generationRef.current;
    const isSurfaceCurrent = capture?.();
    const isMounted = () => generationRef.current === generation;
    return {
      isMounted,
      isCurrent: () => isMounted() && (isSurfaceCurrent?.() ?? true),
    };
  }, [capture]);
  const isLive = useCallback(
    async (target: string) => Boolean(await isSendLive?.(target)),
    [isSendLive],
  );

  const runRecheck = useCallback(() => {
    if (!scope) return Promise.resolve();
    const pending = recheckRef.current?.promise;
    if (pending) return pending;
    const captured = captureCurrent();
    const flight: { promise?: Promise<void> } = {};
    recheckRef.current = flight;
    setIsRechecking(true);
    setDismissible(undefined);
    flight.promise = (async () => {
      try {
        await recheck();
        // What the recheck could not settle may be let go once the user
        // confirms, unless its send is still under way somewhere
        const candidate = await readCandidate(scope);
        const live = candidate ? await isLive(scope) : false;
        if (captured.isCurrent())
          setDismissible(
            candidate && !live ? { ...captured, scope, candidate } : undefined,
          );
      } catch {
        if (captured.isCurrent())
          Toast.error({
            title: intl.formatMessage({ id: ETranslations.global_failed }),
          });
      } finally {
        if (recheckRef.current === flight) recheckRef.current = undefined;
        if (captured.isMounted()) setIsRechecking(false);
      }
    })();
    return flight.promise;
  }, [captureCurrent, intl, isLive, readCandidate, recheck, scope]);

  const runDismiss = useCallback(async () => {
    const target = dismissible;
    if (!target || isDismissingRef.current) return false;
    const clear = () =>
      setDismissible((current) => (current === target ? undefined : current));
    if (!target.isCurrent()) {
      if (target.isMounted()) clear();
      return false;
    }
    isDismissingRef.current = true;
    setIsDismissing(true);
    try {
      // A send that started after the recheck keeps its claim
      if ((await isLive(target.scope)) || !target.isCurrent()) return false;
      return await abandon(target.scope, target.candidate);
    } catch {
      if (target.isCurrent())
        Toast.error({
          title: intl.formatMessage({ id: ETranslations.global_failed }),
        });
      return false;
    } finally {
      isDismissingRef.current = false;
      if (target.isMounted()) {
        clear();
        setIsDismissing(false);
      }
    }
  }, [abandon, dismissible, intl, isLive]);

  return {
    isRechecking,
    canDismiss: Boolean(scope && dismissible?.scope === scope),
    isDismissing,
    recheck: runRecheck,
    dismiss: runDismiss,
  };
}

const abandonFunding = async (
  scope: string,
  candidate: { attemptId: string },
) => (await abandonEarnFunding(scope, candidate.attemptId)).applied;

/** T5 for an Earn funding record: the background decides what may go. */
export function useEarnFundingUnknownRecovery({
  scope,
  recheck,
  isSendLive,
  capture,
}: {
  scope: string | undefined;
  recheck: () => Promise<unknown>;
  // Sends the funding registry does not hold, such as a Loans send
  isSendLive?: (scope: string) => Promise<boolean>;
  capture?: () => () => boolean;
}): IEarnFundingUnknownRecovery {
  const isLive = useCallback(
    async (target: string) =>
      (await isEarnFundingSendLive(target)) ||
      Boolean(await isSendLive?.(target)),
    [isSendLive],
  );
  return useEarnUnknownSendRecovery({
    scope,
    recheck,
    readCandidate: getEarnFundingAbandonCandidate,
    abandon: abandonFunding,
    isSendLive: isLive,
    capture,
  });
}
