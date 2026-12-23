import { useCallback, useMemo } from 'react';

import { useIntl } from 'react-intl';

import { Page } from '@onekeyhq/components';
import backgroundApiProxy from '@onekeyhq/kit/src/background/instance/backgroundApiProxy';
import {
  EarnFormPageTouchContext,
  useEarnFormPageTouch,
} from '@onekeyhq/kit/src/components/AmountKeypad/useAmountKeypadRaise';
import useAppNavigation from '@onekeyhq/kit/src/hooks/useAppNavigation';
import { useAppRoute } from '@onekeyhq/kit/src/hooks/useAppRoute';
import { usePromiseResult } from '@onekeyhq/kit/src/hooks/usePromiseResult';
import {
  getEarnAnalyticsLayout,
  useIsEarnDesktopDesign,
} from '@onekeyhq/kit/src/views/Earn/hooks/useEarnLayout';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import { defaultLogger } from '@onekeyhq/shared/src/logger/logger';
import type {
  EModalStakingRoutes,
  IModalStakingParamList,
} from '@onekeyhq/shared/src/routes';
import earnUtils from '@onekeyhq/shared/src/utils/earnUtils';
import { EEarnLabels } from '@onekeyhq/shared/types/staking';

import { DiscoveryBrowserProviderMirror } from '../../../Discovery/components/DiscoveryBrowserProviderMirror';
import { UniversalClaim } from '../../components/UniversalClaim';
import { useProviderLabel } from '../../hooks/useProviderLabel';
import { useUniversalClaim } from '../../hooks/useUniversalHooks';

const ClaimPage = () => {
  const intl = useIntl();
  const route = useAppRoute<
    IModalStakingParamList,
    EModalStakingRoutes.Claim
  >();
  const {
    accountId,
    networkId,
    amount: initialAmount,
    identity,
    onSuccess,
  } = route.params;
  const { protocolInfo, tokenInfo } = route.params;
  const provider = protocolInfo?.provider || '';
  const info = tokenInfo?.token;
  const symbol = info?.symbol || '';
  const price = tokenInfo?.price ? String(tokenInfo.price) : '0';
  const actionTag = protocolInfo?.stakeTag || '';
  const vault = protocolInfo?.vault || '';
  const appNavigation = useAppNavigation();
  const isEarnDesktopDesign = useIsEarnDesktopDesign();
  const handleClaim = useUniversalClaim({ accountId, networkId });
  const onConfirm = useCallback(
    async (amount: string) => {
      const receiveToken = earnUtils.convertEarnTokenToIToken(info);

      await handleClaim({
        amount,
        identity,
        vault,
        symbol,
        provider,
        protocolVault: vault,
        taskAccountAddress:
          protocolInfo?.earnAccount?.accountId === accountId &&
          protocolInfo.earnAccount.networkId === networkId
            ? protocolInfo.earnAccount.accountAddress
            : undefined,
        stakingInfo: {
          label: EEarnLabels.Claim,
          protocol: earnUtils.getEarnProviderName({
            providerName: provider,
          }),
          protocolLogoURI: protocolInfo?.providerDetail.logoURI,
          receive: receiveToken ? { token: receiveToken, amount } : undefined,
          tags: [actionTag],
        },
        onSuccess: () => {
          appNavigation.pop();
          defaultLogger.staking.page.unstaking({
            token: info,
            stakingProtocol: provider,
            layout: getEarnAnalyticsLayout(isEarnDesktopDesign),
          });
          onSuccess?.();
        },
      });
    },
    [
      handleClaim,
      identity,
      vault,
      symbol,
      provider,
      protocolInfo?.providerDetail.logoURI,
      protocolInfo?.earnAccount,
      accountId,
      networkId,
      info,
      actionTag,
      appNavigation,
      onSuccess,
      isEarnDesktopDesign,
    ],
  );

  const providerLabel = useProviderLabel(provider);

  const { result: estimateFeeResp } = usePromiseResult(async () => {
    const account = await backgroundApiProxy.serviceAccount.getAccount({
      accountId,
      networkId,
    });
    const resp = await backgroundApiProxy.serviceStaking.estimateFee({
      networkId,
      provider,
      symbol,
      action: 'claim',
      amount: '1',
      protocolVault: vault,
      accountAddress: account.address,
      identity,
    });
    return resp;
  }, [accountId, networkId, provider, symbol, vault, identity]);

  // The keypad covers the button (OK-70031): a touch anywhere off the amount
  // puts it away, and what it covers of the form can be scrolled into view, as
  // on Stake's page
  const { pageTouchTarget, handlePageTouchStart } = useEarnFormPageTouch();
  const scrollProps = useMemo(
    () => ({
      // The page's own default, kept beside the touch handler
      showsVerticalScrollIndicator: false,
      keyboardShouldPersistTaps: 'handled' as const,
      onTouchStart: handlePageTouchStart,
    }),
    [handlePageTouchStart],
  );

  return (
    <Page scrollEnabled scrollProps={scrollProps}>
      <Page.Header
        title={intl.formatMessage(
          { id: ETranslations.earn_claim_token },
          { token: symbol },
        )}
      />
      <Page.Body>
        <EarnFormPageTouchContext.Provider value={pageTouchTarget}>
          <UniversalClaim
            accountId={accountId}
            networkId={networkId}
            price={price}
            decimals={protocolInfo?.protocolInputDecimals ?? info?.decimals}
            initialAmount={initialAmount}
            balance={protocolInfo?.claimable ?? '0'}
            tokenSymbol={symbol}
            tokenImageUri={info?.logoURI}
            providerLogo={protocolInfo?.providerDetail.logoURI}
            providerName={provider}
            providerLabel={providerLabel}
            onConfirm={onConfirm}
            estimateFeeResp={estimateFeeResp}
          />
        </EarnFormPageTouchContext.Provider>
      </Page.Body>
    </Page>
  );
};

export default function ClaimPageWithProvider() {
  return (
    <DiscoveryBrowserProviderMirror>
      <ClaimPage />
    </DiscoveryBrowserProviderMirror>
  );
}
