import { useEffect, useMemo, useRef } from 'react';
import type { ReactNode } from 'react';

import { useIsFocused } from '@react-navigation/native';
import { useAtomValue } from 'jotai';
import { selectAtom } from 'jotai/utils';
import { useIntl } from 'react-intl';

import { Notice } from '@onekeyhq/components';
import backgroundApiProxy from '@onekeyhq/kit/src/background/instance/backgroundApiProxy';
import { LocalWalletPoolStatus } from '@onekeyhq/kit/src/components/LocalWalletPoolStatus';
import { LocalWalletPasswordAlert } from '@onekeyhq/kit/src/components/LocalWalletPoolStatus/LocalWalletPasswordAlert';
import { TokenPrivacyPanel } from '@onekeyhq/kit/src/components/LocalWalletPoolStatus/TokenPrivacyPanel';
import { useLocalWalletPool } from '@onekeyhq/kit/src/hooks/useLocalWalletPool';
import { usePromiseResult } from '@onekeyhq/kit/src/hooks/usePromiseResult';
import {
  privacyChainPoolOwnerKey,
  withPrivacyChainPoolProvider,
} from '@onekeyhq/kit/src/states/jotai/contexts/privacyChainPool';
import { useTokenPrivacyStatus } from '@onekeyhq/kit/src/views/AssetDetails/pages/TokenDetails/TokenPrivacyStatus';
import { privacyChainAtom } from '@onekeyhq/kit-bg/src/states/jotai/atoms';
import { XMR_POOL_IDS } from '@onekeyhq/kit-bg/src/vaults/impls/xmr/types';
import {
  EAppEventBusNames,
  appEventBus,
} from '@onekeyhq/shared/src/eventBus/appEventBus';
import { dismissKeyboard } from '@onekeyhq/shared/src/keyboard';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import { PRIVACY_CHAIN_SYNC_POLL_MS } from '@onekeyhq/shared/src/utils/privacyChainSyncPolicy';

import {
  XmrSwapPreflightError,
  assertXmrSwapBalance,
  assertXmrSwapSyncReady,
  readXmrSwapInputAmountAtomic,
} from '../../utils/xmrSwapExecution';

import { SwapSmoothReveal } from './SwapSmoothReveal';

// Both Swap action areas host the notice in a Stack with gap "$2".
const HOST_GAP = 8;

const SyncActionNotice = withPrivacyChainPoolProvider(
  function SyncActionNotice({
    accountId,
    networkId,
    message,
    onSyncStateChange,
  }: {
    accountId: string;
    networkId: string;
    message: string;
    onSyncStateChange: () => Promise<unknown>;
  }) {
    const intl = useIntl();
    const isFocused = useIsFocused();
    const pool = useLocalWalletPool({
      accountId,
      networkId,
      poolId: XMR_POOL_IDS.private,
      isActive: isFocused,
    });
    const canShowAction =
      pool.isReady &&
      pool.pool?.source === 'localScan' &&
      pool.isWalletSupported === true &&
      !pool.state?.privacyDisabled &&
      !pool.isTempWallet &&
      (!pool.enabled || pool.isSyncPaused);
    if (!canShowAction) {
      return (
        <Notice
          testID="swap-xmr-privacy-notice"
          type="warning"
          title={message}
        />
      );
    }
    return (
      <LocalWalletPoolStatus
        accountId={accountId}
        networkId={networkId}
        pool={pool}
        presentation="home"
        renderEnableTrigger={({ onPress, loading, disabled }) => (
          <Notice
            testID="swap-xmr-privacy-notice"
            type="warning"
            title={message}
            action={{
              primary: intl.formatMessage({
                id: pool.isSyncPaused
                  ? ETranslations.global_resume
                  : ETranslations.global_enable,
              }),
              primaryTestID: 'swap-xmr-sync-action',
              isPrimaryLoading: loading,
              isPrimaryDisabled: disabled,
              onPrimaryPress: async () => {
                dismissKeyboard();
                await onPress();
                await onSyncStateChange();
              },
            }}
          />
        )}
      />
    );
  },
);

// Scanning or paused is a sync status, not a warning: the sync card of the
// wallet's token page as it is, with its figures, progress bar and pause or
// resume. One card for both, so pausing and resuming change it in place.
const SyncStatusPanel = withPrivacyChainPoolProvider(function SyncStatusPanel({
  accountId,
  networkId,
}: {
  accountId: string;
  networkId: string;
}) {
  const isFocused = useIsFocused();
  const poolId = XMR_POOL_IDS.private;
  const pool = useLocalWalletPool({
    accountId,
    networkId,
    poolId,
    isActive: isFocused,
  });
  const status = useTokenPrivacyStatus({
    pool,
    ownerKey: privacyChainPoolOwnerKey({ accountId, networkId, poolId }),
  });
  // As on the token page: no Preparing card for the moment the pool is read,
  // and none once synced. The card is taller while it shows figures and a
  // bar, so its height, like its arrival, is eased instead of shoving the
  // button below it.
  return (
    <SwapSmoothReveal
      visible={pool.isReady && status.state !== 'synced'}
      parentGap={HOST_GAP}
      gapSide="bottom"
    >
      <TokenPrivacyPanel {...status} />
    </SwapSmoothReveal>
  );
});

export function SwapXmrPrivacyNotice({
  accountId,
  networkId,
  fromAmount,
  onBalanceVerified,
}: {
  accountId: string;
  networkId: string;
  fromAmount?: string;
  onBalanceVerified?: () => void;
}) {
  const intl = useIntl();
  const isSource = fromAmount !== undefined;
  const scope = `${networkId}:${accountId}:${isSource}`;
  const { result, run } = usePromiseResult(
    async () => {
      const params = { accountId, networkId };
      const { servicePrivacyChain } = backgroundApiProxy;
      const state =
        await servicePrivacyChain.getLocalWalletAccountState(params);
      if (!state.enabled || state.paused || state.privacyDisabled) {
        return { scope, state };
      }
      const [readiness, balance] = await Promise.all([
        servicePrivacyChain.getLocalWalletSendReadiness(params),
        isSource
          ? servicePrivacyChain.getLocalWalletAccountBalance(params)
          : undefined,
      ]);
      return { scope, state, readiness, balance };
    },
    [accountId, isSource, networkId, scope],
    {
      checkIsFocused: true,
      revalidateOnFocus: true,
      pollingInterval: isSource ? PRIVACY_CHAIN_SYNC_POLL_MS : undefined,
      undefinedResultIfError: true,
    },
  );
  useEffect(() => {
    const onAccountsChanged = (event: {
      networkId: string;
      accountIds: string[];
    }) => {
      if (
        event.networkId === networkId &&
        event.accountIds.includes(accountId)
      ) {
        void run();
      }
    };
    appEventBus.on(
      EAppEventBusNames.LocalWalletAccountsChanged,
      onAccountsChanged,
    );
    return () => {
      appEventBus.off(
        EAppEventBusNames.LocalWalletAccountsChanged,
        onAccountsChanged,
      );
    };
  }, [accountId, networkId, run]);

  // The poll above decides whether the wallet can send. A finished backfill is
  // what lets it: ask again when the scanner publishes one, not on the next poll.
  const backfillCompleteAtom = useMemo(
    () =>
      selectAtom(
        privacyChainAtom.atom(),
        (value) =>
          value.progress[`${networkId}:${accountId}`]?.isBackfillComplete ===
          true,
      ),
    [networkId, accountId],
  );
  const isBackfillComplete = useAtomValue(backfillCompleteAtom);
  const wasBackfillCompleteRef = useRef(isBackfillComplete);
  useEffect(() => {
    if (wasBackfillCompleteRef.current === isBackfillComplete) return;
    wasBackfillCompleteRef.current = isBackfillComplete;
    if (isSource && isBackfillComplete) void run();
  }, [isBackfillComplete, isSource, run]);

  if (result?.scope !== scope) return null;

  const { state, readiness, balance } = result;
  let message: string | undefined;
  const needsSyncAction =
    !state.privacyDisabled &&
    !state.pendingOperation &&
    readiness?.status !== 'storageUnsupported' &&
    (!state.enabled || state.paused || readiness?.status === 'chainPaused');
  let showPasswordAlert = false;
  let hasSyncStatus = false;
  if (isSource) {
    try {
      assertXmrSwapSyncReady({ state, readiness, intl });
    } catch (error) {
      if (!(error instanceof XmrSwapPreflightError)) throw error;
      message = error.message;
      hasSyncStatus = error.hasSyncStatus;
    }
    showPasswordAlert =
      !message &&
      balance?.frozen?.some((part) => part.reason === 'needsPassword') === true;
    const amountAtomic = readXmrSwapInputAmountAtomic(fromAmount);
    if (
      !message &&
      amountAtomic &&
      balance?.frozen?.some((part) => part.reason === 'confirming')
    ) {
      try {
        assertXmrSwapBalance({ amountAtomic, balance, pending: false, intl });
      } catch (error) {
        if (!(error instanceof XmrSwapPreflightError)) throw error;
        message = error.message;
      }
    }
  } else if (needsSyncAction || !state.enabled || state.paused) {
    message = intl.formatMessage({
      id:
        state.paused || readiness?.status === 'chainPaused'
          ? ETranslations.syncing_paused__title
          : ETranslations.monero_enable_home__desc,
    });
  }
  if (!message && !showPasswordAlert) return null;

  let notice: ReactNode = null;
  if (message && hasSyncStatus) {
    notice = (
      <SyncStatusPanel
        key={scope}
        accountId={accountId}
        networkId={networkId}
      />
    );
  } else if (message && needsSyncAction) {
    notice = (
      <SyncActionNotice
        key={scope}
        accountId={accountId}
        networkId={networkId}
        message={message}
        onSyncStateChange={run}
      />
    );
  } else if (message) {
    notice = (
      <Notice testID="swap-xmr-privacy-notice" type="warning" title={message} />
    );
  }

  return (
    <>
      {notice}
      {showPasswordAlert ? (
        <LocalWalletPasswordAlert
          networkId={networkId}
          accountId={accountId}
          presentation="notice"
          onVerified={() => {
            void run();
            onBalanceVerified?.();
          }}
        />
      ) : null}
    </>
  );
}
