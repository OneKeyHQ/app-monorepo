import { useEffect, useRef } from 'react';

import BigNumber from 'bignumber.js';

import { BaseUSDC } from '@onekeyhq/shared/src/consts/addresses';
import { defaultLogger } from '@onekeyhq/shared/src/logger/logger';
import { generateUUID } from '@onekeyhq/shared/src/utils/miscUtils';

import { normalizeTaskAccountAddress } from '../../tasks/taskAddress';

import { EARN_GUIDE_SYMBOL, getEarnGuideNetworkId } from './earnGuide.utils';
import { earnGuideStore } from './earnGuideStore';
import {
  getExternalGuideScopeSnapshot,
  subscribeExternalGuideScope,
} from './externalGuideScopeRegistry';

import type { IEarnGuideDepositSubmitted } from '../../utils/guideDepositSubmitted';

type IGuideDepositOrigin = {
  scope: string;
  accountId: string;
  accountAddress: string;
  networkId: string;
  isCurrent: () => boolean;
  isOwnerCurrent: () => boolean;
  isExternal: boolean;
};

let active: (IGuideDepositOrigin & { token: string }) | undefined;
const reconciling = new Map<string, string>();
const RECONCILIATION_TIMEOUT_MS = 15_000;

export function beginGuideDepositOrigin(
  origin: IGuideDepositOrigin,
): string | undefined {
  if (
    !origin.scope ||
    origin.scope === 'none' ||
    !origin.accountId ||
    !origin.accountAddress ||
    reconciling.has(origin.scope) ||
    earnGuideStore.getSnapshot().pendingReconciliation?.[origin.scope] ||
    origin.networkId !== getEarnGuideNetworkId() ||
    !origin.isCurrent()
  )
    return undefined;
  const token = generateUUID();
  active = { ...origin, token };
  return token;
}

export function cancelGuideDepositOrigin(token: string | undefined) {
  if (active?.token === token) active = undefined;
}

export function useGuideDepositOriginLifetime(token: string | undefined) {
  const current = useRef<{ token?: string; generation: symbol } | undefined>(
    undefined,
  );
  useEffect(() => {
    if (!token) return undefined;
    const generation = Symbol('guide-origin');
    current.current = { token, generation };
    return () => {
      queueMicrotask(() => {
        if (
          current.current?.generation === generation ||
          current.current?.token !== token
        ) {
          cancelGuideDepositOrigin(token);
        }
      });
    };
  }, [token]);
}

/** A true result means the event was accepted; persistence is still pending. */
export function recordGuideDepositSubmitted(
  token: string | undefined,
  event: IEarnGuideDepositSubmitted,
): boolean {
  const origin = active;
  const snapshot = earnGuideStore.getSnapshot();
  const live = snapshot.live;
  if (
    !token ||
    !origin ||
    origin.token !== token ||
    (!origin.isExternal &&
      (!origin.isOwnerCurrent() ||
        !origin.isCurrent() ||
        snapshot.previewStep ||
        !live?.hasWallet ||
        live.isWatching ||
        live.scope !== origin.scope)) ||
    event.accountId !== origin.accountId ||
    event.networkId !== origin.networkId ||
    normalizeTaskAccountAddress(event.networkId, event.accountAddress) !==
      normalizeTaskAccountAddress(origin.networkId, origin.accountAddress) ||
    event.symbol.toUpperCase() !== EARN_GUIDE_SYMBOL ||
    !event.offerKey ||
    !event.txid.trim() ||
    !event.provider.trim() ||
    event.tokenIsNative ||
    normalizeTaskAccountAddress(event.networkId, event.tokenAddress) !==
      normalizeTaskAccountAddress(event.networkId, BaseUSDC) ||
    !new BigNumber(event.amount).isFinite() ||
    !new BigNumber(event.amount).gt(0)
  )
    return false;

  active = undefined;
  reconciling.set(origin.scope, token);
  if (
    !earnGuideStore.setReconciliationStatus(origin.scope, token, 'checking')
  ) {
    reconciling.delete(origin.scope);
    return false;
  }
  const patch = {
    depositedAt: Date.now(),
    amount: event.amount,
    vaultKey: event.offerKey,
  };
  let ended = false;
  let status: 'checking' | 'pending' = 'checking';
  let unsubscribeScope = () => {};
  let unsubscribeStore = () => {};
  const markPending = () => {
    if (status === 'pending') return;
    status = 'pending';
    earnGuideStore.setReconciliationStatus(origin.scope, token, status);
  };
  const timer = setTimeout(markPending, RECONCILIATION_TIMEOUT_MS);
  const stop = () => {
    unsubscribeScope();
    unsubscribeStore();
    clearTimeout(timer);
  };
  const check = () => {
    if (ended) return;
    if (!origin.isOwnerCurrent()) {
      ended = true;
      stop();
      markPending();
      return;
    }
    const current = earnGuideStore.getSnapshot();
    if (
      current.previewStep ||
      !current.live?.hasWallet ||
      current.live.isWatching ||
      current.live.scope !== origin.scope ||
      (origin.isExternal &&
        getExternalGuideScopeSnapshot().verifiedScope !== origin.scope)
    )
      return;
    ended = true;
    stop();
    try {
      const saving = earnGuideStore.saveSubmitted(origin.scope, patch, token);
      reconciling.delete(origin.scope);
      earnGuideStore.clearReconciliation(origin.scope, token);
      void saving.catch((error: unknown) => {
        defaultLogger.staking.page.workflowDiagnostic(
          {
            flow: 'earn',
            step: 'recordGuideProgress',
            attemptId: token,
            networkId: origin.networkId,
          },
          error,
        );
      });
    } catch (error) {
      markPending();
      defaultLogger.staking.page.workflowDiagnostic(
        {
          flow: 'earn',
          step: 'recordGuideProgress',
          attemptId: token,
          networkId: origin.networkId,
        },
        error,
      );
    }
  };
  unsubscribeScope = subscribeExternalGuideScope(check);
  unsubscribeStore = earnGuideStore.subscribe(check);
  check();
  return true;
}
