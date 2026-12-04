import { useCallback, useEffect, useRef, useState } from 'react';

import BigNumber from 'bignumber.js';
import { useIntl } from 'react-intl';

import { Button, SizableText, XStack } from '@onekeyhq/components';
import backgroundApiProxy from '@onekeyhq/kit/src/background/instance/backgroundApiProxy';
import { blockIfWalletLocalSecretEnvelopeUnavailable } from '@onekeyhq/kit/src/components/LocalSecretEnvelopeRecovery/walletLocalSecretEnvelopeGuard';
import useAppNavigation from '@onekeyhq/kit/src/hooks/useAppNavigation';
import { useEarnSelectorRevision } from '@onekeyhq/kit/src/views/Earn/hooks/useEarnSelectorRevision.desktop';
import { useVerifiedExternalWalletOwner } from '@onekeyhq/kit/src/views/Earn/hooks/useVerifiedExternalWalletOwner.desktop';
import { normalizeTaskAccountAddress } from '@onekeyhq/kit/src/views/Earn/tasks/taskAddress';
import { useCommittedEarnScopeGuard } from '@onekeyhq/kit/src/views/Staking/hooks/useCommittedEarnScopeGuard';
import { useEarnAccount } from '@onekeyhq/kit/src/views/Staking/hooks/useEarnAccount';
import errorToastUtils from '@onekeyhq/shared/src/errors/utils/errorToastUtils';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import { EModalReceiveRoutes, EModalRoutes } from '@onekeyhq/shared/src/routes';
import networkUtils from '@onekeyhq/shared/src/utils/networkUtils';
import type { IToken } from '@onekeyhq/shared/types/token';

import type { INativeFeeTopUpProps } from './NativeFeeTopUp';

type IFeeAccount = Required<
  Pick<INativeFeeTopUpProps, 'accountId' | 'networkId' | 'feePayerAddress'>
>;

async function readZeroNativeToken({
  accountId,
  networkId,
  feePayerAddress,
}: IFeeAccount) {
  const nativeAddress =
    await backgroundApiProxy.serviceToken.getNativeTokenAddress({ networkId });
  const [item] = await backgroundApiProxy.serviceToken.fetchTokensDetails({
    accountId,
    networkId,
    expectedAccountAddress: feePayerAddress,
    contractList: [nativeAddress],
    withFrozenBalance: true,
  });
  const token = item?.info;
  if (
    !token?.isNative ||
    !token.symbol?.trim() ||
    (token.networkId && token.networkId !== networkId) ||
    (token.accountId && token.accountId !== accountId) ||
    normalizeTaskAccountAddress(networkId, token.address) !==
      normalizeTaskAccountAddress(networkId, nativeAddress) ||
    typeof item.balance !== 'string' ||
    !new BigNumber(item.balance).isZero() ||
    typeof item.balanceParsed !== 'string' ||
    !new BigNumber(item.balanceParsed).isZero()
  )
    return undefined;
  return token;
}

function NativeBalanceRow({
  accountId,
  networkId,
  feePayerAddress,
  inFooter,
}: IFeeAccount & { inFooter?: boolean }) {
  const intl = useIntl();
  const navigation = useAppNavigation();
  const { version, captured, isAligned, isCurrent } = useEarnSelectorRevision();
  const owner = useVerifiedExternalWalletOwner(accountId);
  const { earnAccount, isLoading, isError } = useEarnAccount({ networkId });
  const walletId = captured.active?.wallet?.id;
  const ready = Boolean(
    isAligned &&
    captured.active?.ready &&
    walletId &&
    captured.selected?.walletId === walletId &&
    !isLoading &&
    !isError &&
    earnAccount?.accountId === accountId &&
    earnAccount.networkId === networkId &&
    earnAccount.walletId === walletId &&
    normalizeTaskAccountAddress(networkId, earnAccount.accountAddress) ===
      normalizeTaskAccountAddress(networkId, feePayerAddress) &&
    owner.isReady,
  );
  const [revision, setRevision] = useState(0);
  const scope = useCommittedEarnScopeGuard(
    JSON.stringify([
      accountId,
      networkId,
      feePayerAddress,
      walletId,
      version,
      owner.validationRevision,
      ready,
      revision,
    ]),
  );
  const [zero, setZero] = useState<{ scope: typeof scope; token: IToken }>();
  const opening = useRef(false);
  const readBalance = useCallback(
    () => readZeroNativeToken({ accountId, networkId, feePayerAddress }),
    [accountId, networkId, feePayerAddress],
  );
  useEffect(() => {
    if (!ready) return;
    let active = true;
    void readBalance().then(
      (token) => {
        if (active && scope.isCurrent() && isCurrent())
          setZero(token ? { scope, token } : undefined);
      },
      () => {
        if (active && scope.isCurrent()) setZero(undefined);
      },
    );
    return () => {
      active = false;
    };
  }, [isCurrent, readBalance, ready, scope]);
  const token = ready && zero?.scope === scope ? zero.token : undefined;
  if (!token || !walletId) return null;
  const openTopUp = async () => {
    const canOpen = () => scope.isCurrent() && isCurrent() && owner.isCurrent();
    if (opening.current || !canOpen()) return;
    opening.current = true;
    try {
      const feeToken = await readBalance().catch(() => undefined);
      if (!canOpen()) return;
      if (!feeToken) {
        setZero(undefined);
        return;
      }
      if (
        await blockIfWalletLocalSecretEnvelopeUnavailable({
          walletId,
          accountId,
        })
      )
        return;
      if (!canOpen() || !(await owner.verifyCurrent()) || !canOpen()) return;
      navigation.pushModal(EModalRoutes.ReceiveModal, {
        screen: EModalReceiveRoutes.ReceiveSelector,
        params: {
          accountId,
          networkId,
          walletId,
          token: feeToken,
          onClose: () => {
            if (scope.isCurrent() && isCurrent())
              setRevision((current) => current + 1);
          },
        },
      });
    } finally {
      opening.current = false;
    }
  };
  return (
    <XStack
      ai="center"
      jc="space-between"
      gap="$2"
      mx={inFooter ? '$5' : undefined}
    >
      <SizableText size="$bodyMd" color="$textSubdued">
        {intl.formatMessage({ id: ETranslations.global_wallet_balance })}
        {' · 0 '}
        {token.symbol}
      </SizableText>
      <Button
        testID="earn-native-fee-top-up"
        size="small"
        variant="tertiary"
        onPress={() => void openTopUp().catch(errorToastUtils.showToastOfError)}
      >
        {intl.formatMessage({ id: ETranslations.global_top_up })}
      </Button>
    </XStack>
  );
}

export function NativeFeeTopUp({
  accountId,
  networkId,
  feePayerAddress,
  feeFiatValue,
  inFooter,
}: INativeFeeTopUpProps) {
  const fee = new BigNumber(feeFiatValue ?? '');
  // A UTXO selection can have a different spendable balance than the account total.
  if (
    !accountId ||
    !networkId ||
    !feePayerAddress ||
    !fee.isFinite() ||
    !fee.gt(0) ||
    !(
      networkUtils.isEvmNetwork({ networkId }) ||
      networkUtils.isSolanaNetworkByNetworkId(networkId)
    )
  )
    return null;
  return (
    <NativeBalanceRow
      accountId={accountId}
      networkId={networkId}
      feePayerAddress={feePayerAddress}
      inFooter={inFooter}
    />
  );
}
