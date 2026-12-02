import { useCallback, useId, useMemo, useRef, useState } from 'react';

import { useNavigation } from '@react-navigation/native';
import { useIntl } from 'react-intl';

import { Button, YStack } from '@onekeyhq/components';
import useAppNavigation from '@onekeyhq/kit/src/hooks/useAppNavigation';
import { useEarnSelectorRevision } from '@onekeyhq/kit/src/views/Earn/hooks/useEarnSelectorRevision.desktop';
import { WalletActionReceive } from '@onekeyhq/kit/src/views/Home/components/WalletActions/WalletActionReceive';
import { EarnFormFooter } from '@onekeyhq/kit/src/views/Staking/components/EarnFormFooter';
import { TradeOrBuy } from '@onekeyhq/kit/src/views/Staking/components/TradeOrBuy';
import { useCommittedEarnScopeGuard } from '@onekeyhq/kit/src/views/Staking/hooks/useCommittedEarnScopeGuard';
import { useEarnAccount } from '@onekeyhq/kit/src/views/Staking/hooks/useEarnAccount';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import { EModalReceiveRoutes, EModalRoutes } from '@onekeyhq/shared/src/routes';
import { buildSwapSelectedTokensColdStartAccountKey } from '@onekeyhq/shared/src/utils/swapColdStartCacheSnapshotUtils';

import type { IEarnAddFundsProps } from './EarnAddFunds';

export function EarnAddFunds({
  accountId,
  networkId,
  token,
  shortfall,
  ownerCapability,
}: IEarnAddFundsProps) {
  const intl = useIntl();
  const navigation = useAppNavigation();
  const screenNavigation = useNavigation();
  const receivePending = useRef(false);
  const selector = useEarnSelectorRevision();
  const { earnAccount, isLoading, isError, refreshAccount } = useEarnAccount({
    networkId,
  });
  const scopeKey = JSON.stringify([
    accountId,
    networkId,
    token.address,
    token.symbol,
    token.decimals,
    token.isNative,
    token.networkId,
    selector.version,
    earnAccount?.accountId,
    earnAccount?.accountAddress,
    earnAccount?.walletId,
    isLoading,
    isError,
  ]);
  const scope = useCommittedEarnScopeGuard(scopeKey);
  const [expandedState, setExpandedState] = useState<{
    scopeKey: string;
    revision: number;
  }>();
  const revisionRef = useRef(0);
  const contentId = useId();
  const walletId = selector.captured.active?.wallet?.id;
  const isReady = Boolean(
    selector.isAligned &&
    selector.captured.active?.ready &&
    walletId &&
    selector.captured.selected?.walletId === walletId &&
    !isLoading &&
    !isError &&
    earnAccount?.accountId === accountId &&
    earnAccount.networkId === networkId &&
    earnAccount.walletId === walletId &&
    (!token.networkId || token.networkId === networkId) &&
    (!ownerCapability || ownerCapability.isCurrent()),
  );
  const isScopeCurrent = useCallback(
    () =>
      isReady &&
      scope.isCurrent() &&
      selector.isCurrent() &&
      (!ownerCapability || ownerCapability.isCurrent()),
    [isReady, ownerCapability, scope, selector],
  );
  const isCurrent = useCallback(
    () =>
      isScopeCurrent() &&
      expandedState?.scopeKey === scopeKey &&
      expandedState.revision === revisionRef.current,
    [expandedState, isScopeCurrent, scopeKey],
  );
  const verifyCurrent = useCallback(async () => {
    if (!isCurrent()) return false;
    if (ownerCapability && !(await ownerCapability.verifyCurrent())) {
      return false;
    }
    return isCurrent();
  }, [isCurrent, ownerCapability]);
  const actionGuard = useMemo(
    () => ({
      isCurrent,
      verifyCurrent,
      walletId: walletId ?? '',
      walletType: selector.captured.active?.wallet?.type,
      importAccountKey: buildSwapSelectedTokensColdStartAccountKey(
        selector.captured.active,
      ),
    }),
    [isCurrent, selector.captured.active, verifyCurrent, walletId],
  );
  const receiveIndexedAccountId = earnAccount?.account?.indexedAccountId;
  const receiveReady = Boolean(
    earnAccount?.accountAddress && (token.isNative || token.address),
  );
  const receive = useCallback(async () => {
    if (
      !receiveReady ||
      receivePending.current ||
      !isCurrent() ||
      !screenNavigation.isFocused() ||
      !walletId
    )
      return;
    receivePending.current = true;
    try {
      if (
        !(await verifyCurrent()) ||
        !isCurrent() ||
        !screenNavigation.isFocused()
      )
        return;
      navigation.pushModal(EModalRoutes.ReceiveModal, {
        screen: EModalReceiveRoutes.ReceiveToken,
        params: {
          accountId,
          networkId,
          walletId,
          indexedAccountId: receiveIndexedAccountId,
          token,
          disableSelector: true,
          source: 'earn',
        },
      });
    } finally {
      receivePending.current = false;
    }
  }, [
    accountId,
    isCurrent,
    navigation,
    networkId,
    receiveReady,
    screenNavigation,
    receiveIndexedAccountId,
    token,
    verifyCurrent,
    walletId,
  ]);
  const expanded = Boolean(
    isReady &&
    expandedState?.scopeKey === scopeKey &&
    expandedState.revision === revisionRef.current,
  );
  return (
    <EarnFormFooter
      isInModalContext
      extraContent={
        <YStack id={contentId}>
          {expanded ? (
            <TradeOrBuy
              token={token}
              accountId={accountId}
              networkId={networkId}
              actionGuard={actionGuard}
              receiveAction={
                <WalletActionReceive
                  source="earn"
                  customization={{ onPress: receive }}
                  renderTrigger={({ disabled, onPress }) => (
                    <Button
                      testID="earn-add-funds-receive"
                      size="small"
                      disabled={disabled || !receiveReady}
                      onPress={() => {
                        if (
                          receiveReady &&
                          isCurrent() &&
                          screenNavigation.isFocused()
                        )
                          onPress();
                      }}
                    >
                      {intl.formatMessage({ id: ETranslations.global_receive })}
                    </Button>
                  )}
                />
              }
              containerStyle={{ pt: '$0' }}
            />
          ) : null}
          {isError && selector.isAligned ? (
            <Button
              testID="earn-add-funds-retry"
              size="small"
              onPress={() => void refreshAccount()}
            >
              {intl.formatMessage({ id: ETranslations.global_retry })}
            </Button>
          ) : null}
        </YStack>
      }
      confirmText={intl.formatMessage(
        { id: ETranslations.tx_confirm_fee_add_at_least__title },
        { amount: `${shortfall} ${token.symbol}` },
      )}
      confirmButtonProps={{
        disabled: !isReady,
        loading: isLoading,
        testID: 'earn-add-funds-toggle',
        'aria-expanded': expanded,
        'aria-controls': contentId,
        onPress: () => {
          if (!isScopeCurrent()) return;
          revisionRef.current += 1;
          setExpandedState(
            expanded ? undefined : { scopeKey, revision: revisionRef.current },
          );
        },
      }}
    />
  );
}
