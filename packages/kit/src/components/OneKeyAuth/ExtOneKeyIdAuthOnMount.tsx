import { memo, useEffect, useRef } from 'react';

import {
  getSanitizedAuthErrorText,
  logOneKeyIdLoginFailureReason,
} from '@onekeyhq/kit/src/views/Prime/components/oneKeyIdLoginToastUtils';
import { usePrimeFreeTrialPendingActionRunner } from '@onekeyhq/kit/src/views/Prime/hooks/usePrimeFreeTrialPendingAction';
import { usePrimeFreeTrialUpgrade } from '@onekeyhq/kit/src/views/Prime/hooks/usePrimeFreeTrialUpgrade';
import { EExtOneKeyIdAuthFlow } from '@onekeyhq/shared/src/consts/authConsts';
import {
  PrimeLoginDialogCancelError,
  PrimeLoginDialogViewPrimeError,
} from '@onekeyhq/shared/src/errors';
import { defaultLogger } from '@onekeyhq/shared/src/logger/logger';
import platformEnv from '@onekeyhq/shared/src/platformEnv';
import timerUtils from '@onekeyhq/shared/src/utils/timerUtils';

import backgroundApiProxy from '../../background/instance/backgroundApiProxy';

import { consumeExtOneKeyIdAuthFlowFromUrl } from './extOneKeyIdAuthExpandTab';
import { useOneKeyAuth } from './useOneKeyAuth';

// Module-level flag: overlapping flows must not stack. A relay can arrive
// while a previous relay's dialog is still open (the popup focuses this tab
// and rewrites the hash). Dedup of the relay params themselves is handled by
// consumeExtOneKeyIdAuthFlowFromUrl, which strips them from the URL on first
// consume, so remounts and repeated hashchange events are naturally no-ops.
let isFlowRunning = false;

// Auto-resumes a OneKey ID auth flow handed off from the extension action
// popup (see extOneKeyIdAuthExpandTab.ts). Only the expand tab runs the
// flow; everywhere else this component is a no-op.
//
// The handoff arrives in two ways:
// - a freshly created expand tab: the relay params are in the initial URL
//   and are consumed on mount;
// - an EXISTING expand tab reused by bg openExpandTab: chrome.tabs.update
//   with a hash-only URL change is a same-document navigation that does NOT
//   reload the page, so the relay is only observable via the 'hashchange'
//   event (same Chrome behavior that
//   useExtensionMarketTokenDetailHashNavigation works around).
function ExtOneKeyIdAuthOnMountCmp() {
  const { loginOneKeyId } = useOneKeyAuth();
  const runPrimeFreeTrialPendingAction = usePrimeFreeTrialPendingActionRunner();
  // Ref keeps the hashchange subscription stable while the runner identity
  // follows free-trial state changes.
  const runPrimeFreeTrialPendingActionRef = useRef(
    runPrimeFreeTrialPendingAction,
  );
  runPrimeFreeTrialPendingActionRef.current = runPrimeFreeTrialPendingAction;
  const { openPrimeDashboard } = usePrimeFreeTrialUpgrade();
  const openPrimeDashboardRef = useRef(openPrimeDashboard);
  openPrimeDashboardRef.current = openPrimeDashboard;

  useEffect(() => {
    if (!platformEnv.isExtensionUiExpandTab) {
      return;
    }
    const runPendingAuthFlow = () => {
      // Consume (and strip) the params even when a flow is already running:
      // the URL must never keep stale relay params that a manual refresh
      // would re-trigger.
      const flowInfo = consumeExtOneKeyIdAuthFlowFromUrl();
      if (!flowInfo) {
        return;
      }
      if (isFlowRunning) {
        // The previous relay's dialog is still open and this tab has just
        // been focused, so the user already sees the flow UI.
        return;
      }
      isFlowRunning = true;
      void (async () => {
        // Let the app finish mounting so the dialog overlay renders reliably.
        await timerUtils.wait(600);
        const loginStartedAt = Date.now();
        try {
          if (flowInfo.flow === EExtOneKeyIdAuthFlow.Login) {
            const featureId = flowInfo.freeTrialFeatureId;
            // The popup hands the free-trial login off without a result, so
            // this tab reports it.
            const logLoginResult = (
              result: 'success' | 'cancelled' | 'failed' | 'viewPrime',
            ) => {
              if (featureId) {
                defaultLogger.prime.subscription.primeFreeTrialLoginResult({
                  featureName: featureId,
                  featureId,
                  result,
                });
              }
            };
            try {
              await loginOneKeyId({
                toOneKeyIdPageOnLoginSuccess:
                  flowInfo.toOneKeyIdPageOnLoginSuccess,
                freeTrialFeatureId: featureId,
              });
            } catch (loginError) {
              if (loginError instanceof PrimeLoginDialogCancelError) {
                // Only drop the free-trial action this login was started
                // for; one saved by the popup meanwhile is kept.
                const droppedAction =
                  await backgroundApiProxy.servicePrimeFreeTrial.clearPendingActionCreatedBefore(
                    { timestamp: loginStartedAt },
                  );
                const isViewPrime =
                  loginError instanceof PrimeLoginDialogViewPrimeError;
                logLoginResult(isViewPrime ? 'viewPrime' : 'cancelled');
                if (isViewPrime && featureId) {
                  openPrimeDashboardRef.current({
                    featureId,
                    networkId: droppedAction?.networkId,
                    freeTrialReason: 'loginDialog',
                  });
                }
              } else {
                logLoginResult('failed');
              }
              throw loginError;
            }
            logLoginResult('success');
            // Continue the free-trial action the popup saved before the
            // hand-off, if any. LegacyOAuthBind never consumes the slot.
            await runPrimeFreeTrialPendingActionRef.current();
          } else if (flowInfo.flow === EExtOneKeyIdAuthFlow.LegacyOAuthBind) {
            // Lazy import keeps the Prime bind dialog out of the home bundle
            // on platforms that never run this flow.
            const { showOneKeyIdLegacyOAuthBindDialog } =
              await import('../../views/Prime/components/OneKeyIdLegacyOAuthBind/OneKeyIdLegacyOAuthBind');
            await showOneKeyIdLegacyOAuthBindDialog({
              type: 'check-required',
              provider: flowInfo.provider,
            });
          }
        } catch (error) {
          if (error instanceof PrimeLoginDialogCancelError) {
            return;
          }
          logOneKeyIdLoginFailureReason(
            `ExtOneKeyIdAuthOnMount auth flow failed: ${getSanitizedAuthErrorText(
              error,
            )}`,
            error,
            { trigger: 'interactive' },
          );
        } finally {
          isFlowRunning = false;
        }
      })();
    };

    runPendingAuthFlow();
    globalThis.addEventListener('hashchange', runPendingAuthFlow);
    return () => {
      globalThis.removeEventListener('hashchange', runPendingAuthFlow);
    };
  }, [loginOneKeyId]);

  return null;
}

export const ExtOneKeyIdAuthOnMount = memo(ExtOneKeyIdAuthOnMountCmp);
