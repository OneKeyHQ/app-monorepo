import { useEffect, useMemo, useRef } from 'react';
import type { ReactNode } from 'react';

import { useIsFocused } from '@react-navigation/native';
import { useAtomValue } from 'jotai';
import { selectAtom } from 'jotai/utils';
import { useIntl } from 'react-intl';
import Animated, {
  Easing,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withRepeat,
  withTiming,
} from 'react-native-reanimated';

import { Notice, SizableText, Stack, XStack } from '@onekeyhq/components';
import backgroundApiProxy from '@onekeyhq/kit/src/background/instance/backgroundApiProxy';
import { LocalWalletPoolStatus } from '@onekeyhq/kit/src/components/LocalWalletPoolStatus';
import { LocalWalletPasswordAlert } from '@onekeyhq/kit/src/components/LocalWalletPoolStatus/LocalWalletPasswordAlert';
import { useLocalWalletPool } from '@onekeyhq/kit/src/hooks/useLocalWalletPool';
import { usePromiseResult } from '@onekeyhq/kit/src/hooks/usePromiseResult';
import { withPrivacyChainPoolProvider } from '@onekeyhq/kit/src/states/jotai/contexts/privacyChainPool';
import { privacyChainAtom } from '@onekeyhq/kit-bg/src/states/jotai/atoms';
import { XMR_POOL_IDS } from '@onekeyhq/kit-bg/src/vaults/impls/xmr/types';
import {
  EAppEventBusNames,
  appEventBus,
} from '@onekeyhq/shared/src/eventBus/appEventBus';
import { dismissKeyboard } from '@onekeyhq/shared/src/keyboard';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import {
  PRIVACY_CHAIN_SYNC_POLL_MS,
  getPrivacyChainBlocksLeft,
} from '@onekeyhq/shared/src/utils/privacyChainSyncPolicy';

import {
  XmrSwapPreflightError,
  assertXmrSwapBalance,
  assertXmrSwapSyncReady,
  readXmrSwapInputAmountAtomic,
} from '../../utils/xmrSwapExecution';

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

const RING_SIZE = 20;
const RING_SPIN_MS = 800;
const RING_STYLE = { width: RING_SIZE, height: RING_SIZE } as const;

// The system spinner is spokes on iOS and a ring elsewhere; this ring is the
// same on every platform.
function SyncingRing() {
  const rotation = useSharedValue(0);
  useEffect(() => {
    rotation.value = withRepeat(
      withTiming(360, { duration: RING_SPIN_MS, easing: Easing.linear }),
      -1,
      false,
    );
  }, [rotation]);
  const animatedStyle = useAnimatedStyle(() => ({
    transform: [{ rotate: `${rotation.value}deg` }],
  }));
  return (
    <Animated.View
      testID="swap-xmr-syncing-ring"
      pointerEvents="none"
      style={[RING_STYLE, animatedStyle]}
    >
      <Stack
        width={RING_SIZE}
        height={RING_SIZE}
        borderRadius={RING_SIZE / 2}
        borderWidth={2.5}
        borderColor="$neutral5"
        borderTopColor="$iconSubdued"
      />
    </Animated.View>
  );
}

// Still scanning is progress, not a warning: a spinner like the wallet's sync
// status, on the surface the other Swap notices use.
function SyncingNotice({ message }: { message: string }) {
  const reducedMotion = useReducedMotion();
  if (reducedMotion) {
    return (
      <Notice
        testID="swap-xmr-privacy-notice"
        type="default"
        icon="RefreshCwOutline"
        title={message}
      />
    );
  }
  return (
    <XStack
      testID="swap-xmr-privacy-notice"
      px="$4"
      py="$3.5"
      gap="$2"
      alignItems="flex-start"
      bg="$bgStrong"
      borderRadius="$3"
      borderCurve="continuous"
    >
      <SyncingRing />
      <SizableText flex={1} size="$bodyMdMedium">
        {message}
      </SizableText>
    </XStack>
  );
}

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

  // The scanner publishes this account's progress after every step. The block
  // count follows that; the poll above still decides whether the wallet can send.
  const progressAtom = useMemo(
    () =>
      selectAtom(
        privacyChainAtom.atom(),
        (value) => value.progress[`${networkId}:${accountId}`],
      ),
    [networkId, accountId],
  );
  const publishedProgress = useAtomValue(progressAtom);
  const liveBlocksLeft = getPrivacyChainBlocksLeft(publishedProgress);
  // A finished backfill is what lets the wallet send: ask again then, not on the next poll.
  const isBackfillComplete = publishedProgress?.isBackfillComplete === true;
  const wasBackfillCompleteRef = useRef(isBackfillComplete);
  useEffect(() => {
    if (wasBackfillCompleteRef.current === isBackfillComplete) return;
    wasBackfillCompleteRef.current = isBackfillComplete;
    if (isSource && isBackfillComplete) void run();
  }, [isBackfillComplete, isSource, run]);

  if (result?.scope !== scope) return null;

  const { state, balance } = result;
  const readiness =
    result.readiness &&
    !result.readiness.canSend &&
    typeof result.readiness.blocksLeft === 'number' &&
    typeof liveBlocksLeft === 'number'
      ? { ...result.readiness, blocksLeft: liveBlocksLeft }
      : result.readiness;
  let message: string | undefined;
  const needsSyncAction =
    !state.privacyDisabled &&
    !state.pendingOperation &&
    readiness?.status !== 'storageUnsupported' &&
    (!state.enabled || state.paused || readiness?.status === 'chainPaused');
  let showPasswordAlert = false;
  let isSyncing = false;
  if (isSource) {
    try {
      assertXmrSwapSyncReady({ state, readiness, intl });
    } catch (error) {
      if (!(error instanceof XmrSwapPreflightError)) throw error;
      message = error.message;
      isSyncing = error.isSyncing;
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
  if (message && needsSyncAction) {
    notice = (
      <SyncActionNotice
        key={scope}
        accountId={accountId}
        networkId={networkId}
        message={message}
        onSyncStateChange={run}
      />
    );
  } else if (message && isSyncing) {
    notice = <SyncingNotice message={message} />;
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
