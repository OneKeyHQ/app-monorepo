import { useEffect, useLayoutEffect, useRef, useState } from 'react';

export type IEarnFooterAction = {
  text: string;
  onPress: () => void;
  loading?: boolean;
  disabled?: boolean;
};

export type IEarnActionGuardVerificationOptions = {
  allowRevoke?: boolean;
};

export type IEarnActionGuard = {
  action?: IEarnFooterAction;
  loading: boolean;
  blocked: boolean;
  verifyBeforeAction: (
    options?: IEarnActionGuardVerificationOptions,
  ) => Promise<boolean>;
  isActionAllowed?: () => boolean;
};

export function useEarnActionGuard({
  action,
  override,
  guard,
  identity,
  isChecking = false,
}: {
  action: IEarnFooterAction;
  override?: IEarnFooterAction;
  guard?: IEarnActionGuard;
  identity: string;
  /**
   * The amount on screen is fine as far as the form can tell, and the answers
   * it needs are on their way. The button keeps the look it had when the form
   * last settled, rather than going grey under a spinner and back with every
   * keystroke (QA 050). A press in that moment shows its spinner, waits for
   * the answers and goes only if they pass for the same amount: it runs the
   * settled action as a press made then would, through the same checks. A
   * new amount (a new identity) drops it
   */
  isChecking?: boolean;
}): IEarnFooterAction {
  const [scope, setScope] = useState(() => ({ identity }));
  if (scope.identity !== identity) setScope({ identity });
  const committedRef = useRef({ scope, action, override, guard });
  useLayoutEffect(() => {
    committedRef.current = { scope, action, override, guard };
  }, [scope, action, override, guard]);
  const lifetimeRef = useRef<object | undefined>(undefined);
  useLayoutEffect(() => {
    const lifetime = {};
    lifetimeRef.current = lifetime;
    return () => {
      if (lifetimeRef.current === lifetime) lifetimeRef.current = undefined;
    };
  }, []);

  let resolved: IEarnFooterAction;
  if (override) {
    resolved = override;
  } else if (guard?.action) {
    resolved = guard.action;
  } else if (!guard) {
    resolved = action;
  } else {
    resolved = {
      text: action.text,
      loading: Boolean(action.loading || guard.loading),
      disabled: Boolean(action.disabled || guard.blocked),
      onPress: () => {
        const lifetime = lifetimeRef.current;
        if (!lifetime || committedRef.current.scope !== scope) return;
        void (async () => {
          const verified = await guard.verifyBeforeAction();
          const current = committedRef.current;
          if (
            verified &&
            lifetimeRef.current === lifetime &&
            current.scope === scope &&
            current.action.onPress === action.onPress &&
            !current.action.disabled &&
            !current.override &&
            !current.guard?.action &&
            (current.guard?.isActionAllowed?.() ?? !current.guard?.blocked) &&
            current.guard?.verifyBeforeAction === guard.verifyBeforeAction
          ) {
            action.onPress();
          }
        })();
      },
    };
  }

  // Only the form's own action is held: an override or a guard's step has
  // nothing to do with the amount being checked
  const holds = isChecking && !override && !guard?.action;
  const resolvedLoading = Boolean(resolved.loading);
  const resolvedDisabled = Boolean(resolved.disabled);
  // Whether the button was off as of the last commit the form was settled
  // in. A spinner is never held: it belongs to what ran then (an approval,
  // a send), not to the amount being checked now
  const settledDisabledRef = useRef(resolvedDisabled);
  const resolvedRef = useRef(resolved);
  useLayoutEffect(() => {
    resolvedRef.current = resolved;
    if (!holds && !resolvedLoading) {
      settledDisabledRef.current = resolvedDisabled;
    }
  });
  // A press made while the answers were on their way, for this scope
  const [queued, setQueued] = useState<{ scope: object } | undefined>();
  useEffect(() => {
    if (!queued) return;
    if (queued.scope !== scope) {
      setQueued(undefined);
      return;
    }
    if (isChecking) return;
    setQueued(undefined);
    const settled = resolvedRef.current;
    if (!override && !guard?.action && !settled.disabled && !settled.loading) {
      settled.onPress();
    }
  }, [guard?.action, isChecking, override, queued, scope]);

  if (!holds) return resolved;
  return {
    text: resolved.text,
    loading: queued?.scope === scope,
    disabled: settledDisabledRef.current,
    onPress: () => {
      // A button that looks off takes no press, whoever calls
      if (settledDisabledRef.current) return;
      if (committedRef.current.scope !== scope) return;
      setQueued({ scope });
    },
  };
}
