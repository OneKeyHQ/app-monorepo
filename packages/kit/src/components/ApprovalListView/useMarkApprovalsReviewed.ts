import { useCallback } from 'react';

import { useFocusEffect } from '@react-navigation/core';

import {
  EAppEventBusNames,
  appEventBus,
} from '@onekeyhq/shared/src/eventBus/appEventBus';
import { defaultLogger } from '@onekeyhq/shared/src/logger/logger';

import backgroundApiProxy from '../../background/instance/backgroundApiProxy';

export function useMarkApprovalsReviewed(
  accountId?: string,
  networkId?: string,
  indexedAccountId?: string,
) {
  useFocusEffect(
    useCallback(() => {
      if (!accountId || !networkId) return;
      void backgroundApiProxy.serviceApproval
        .markRiskApprovalsDotSeen({ accountId, networkId })
        .then(() =>
          appEventBus.emit(EAppEventBusNames.RiskApprovalsReviewed, {
            accountId,
            networkId,
            indexedAccountId,
          }),
        )
        .catch((error: unknown) =>
          defaultLogger.approval.revokeSuggestion.consoleError(
            'Failed to persist risk approval review',
            error,
          ),
        );
    }, [accountId, networkId, indexedAccountId]),
  );
}
