import { useCallback } from 'react';

import { useIntl } from 'react-intl';

import { Page } from '@onekeyhq/components';
import backgroundApiProxy from '@onekeyhq/kit/src/background/instance/backgroundApiProxy';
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
import accountUtils from '@onekeyhq/shared/src/utils/accountUtils';
import earnUtils from '@onekeyhq/shared/src/utils/earnUtils';
import networkUtils from '@onekeyhq/shared/src/utils/networkUtils';
import { EEarnLabels } from '@onekeyhq/shared/types/staking';

import { type IOnSelectOption, OptionList } from '../../components/OptionList';
import {
  PageFrame,
  SimpleSpinnerSkeleton,
  isErrorState,
  isLoadingState,
} from '../../components/PageFrame';
import { useUniversalClaim } from '../../hooks/useUniversalHooks';

const ClaimOptions = () => {
  const appRoute = useAppRoute<
    IModalStakingParamList,
    EModalStakingRoutes.ClaimOptions
  >();
  const appNavigation = useAppNavigation();
  const isEarnDesktopDesign = useIsEarnDesktopDesign();
  const {
    accountId,
    networkId,
    protocolInfo,
    tokenInfo,
    symbol,
    provider,
    onSuccess: externalOnSuccess,
  } = appRoute.params;

  const finalProvider = provider || protocolInfo?.provider || '';
  const finalSymbol = symbol || tokenInfo?.token.symbol || '';
  const { result, isLoading, run, setResult } = usePromiseResult(
    () =>
      backgroundApiProxy.serviceStaking.getClaimableList({
        networkId,
        accountId,
        symbol: finalSymbol,
        provider: finalProvider,
        vault: protocolInfo?.vault,
      }),
    [accountId, networkId, finalSymbol, finalProvider, protocolInfo?.vault],
    { watchLoading: true },
  );

  const handleClaim = useUniversalClaim({ accountId, networkId });

  const onPress = useCallback<IOnSelectOption>(
    async ({ item }) => {
      const receiveToken = earnUtils.convertEarnTokenToIToken(tokenInfo?.token);

      await handleClaim({
        identity: item.id,
        amount: item.amount,
        symbol: finalSymbol,
        provider: finalProvider,
        protocolVault: protocolInfo?.vault || '',
        vault: protocolInfo?.vault || '',
        claimApprove: result?.claimApprove,
        claimFollowUp: result?.claimFollowUp,
        onConversionUnconfirmed: () => {
          // Keep other claims available, but never resubmit this snapshot.
          // Reopening Claim Options fetches eligibility from the server again.
          setResult((current) => {
            if (!current?.items.includes(item)) return current;
            return {
              ...current,
              items: current.items.map((entry) =>
                entry === item
                  ? { ...entry, extra: { ...entry.extra, disabled: true } }
                  : entry,
              ),
            };
          });
        },
        taskAccountAddress:
          protocolInfo?.earnAccount?.accountId === accountId &&
          protocolInfo.earnAccount.networkId === networkId
            ? protocolInfo.earnAccount.accountAddress
            : undefined,
        stakingInfo: {
          label: EEarnLabels.Claim,
          protocol: earnUtils.getEarnProviderName({
            providerName: finalProvider,
          }),
          protocolLogoURI: protocolInfo?.providerDetail.logoURI,
          receive: receiveToken
            ? { token: receiveToken, amount: item.amount }
            : undefined,
          tags: protocolInfo?.stakeTag ? [protocolInfo.stakeTag] : [],
        },
        onSubmitted: async (_txid, accountAddress, accountPublicKey) => {
          await backgroundApiProxy.serviceStaking.addBabylonTrackingItem({
            txId: item.id,
            action: 'claim',
            createAt: Date.now(),
            accountId,
            networkId,
            amount: item.amount,
          });
          if (finalProvider === 'babylon') {
            void backgroundApiProxy.serviceStaking
              .babylonClaimRecord({
                accountId,
                networkId,
                provider: finalProvider,
                symbol: finalSymbol,
                identity: item.id,
                expectedAccountAddress: accountAddress,
                ...(accountPublicKey
                  ? { expectedAccountPublicKey: accountPublicKey }
                  : undefined),
              })
              .catch(() => {
                defaultLogger.staking.page.workflowDiagnostic({
                  flow: 'earn',
                  step: 'recordBabylonClaim',
                });
              });
          }
        },
        onSuccess: () => {
          appNavigation.pop();
          defaultLogger.staking.page.unstaking({
            token: tokenInfo?.token,
            stakingProtocol: finalProvider,
            layout: getEarnAnalyticsLayout(isEarnDesktopDesign),
          });
          externalOnSuccess?.();
        },
      });
    },
    [
      handleClaim,
      setResult,
      result?.claimApprove,
      result?.claimFollowUp,
      finalSymbol,
      finalProvider,
      protocolInfo?.vault,
      protocolInfo?.earnAccount,
      protocolInfo?.providerDetail.logoURI,
      protocolInfo?.stakeTag,
      tokenInfo?.token,
      appNavigation,
      accountId,
      networkId,
      externalOnSuccess,
      isEarnDesktopDesign,
    ],
  );

  const intl = useIntl();

  return (
    <Page scrollEnabled>
      <Page.Header
        title={intl.formatMessage({
          id: ETranslations.earn_select_a_claimable_order,
        })}
      />
      <Page.Body>
        <PageFrame
          LoadingSkeleton={SimpleSpinnerSkeleton}
          loading={isLoadingState({ result, isLoading })}
          error={isErrorState({ result, isLoading })}
          onRefresh={run}
        >
          {result ? (
            <OptionList
              items={result.items}
              token={result.token}
              network={result.network}
              description={result.description}
              showDescription
              onPress={onPress}
              onConfirmText={intl.formatMessage({
                id: ETranslations.earn_claim,
              })}
              extraFields={
                networkUtils.isBTCNetwork(networkId)
                  ? [
                      {
                        name: intl.formatMessage({
                          id: ETranslations.global_status,
                        }),
                        renderItem() {
                          return intl.formatMessage({
                            id: ETranslations.earn_claimable,
                          });
                        },
                      },
                      {
                        name: intl.formatMessage({
                          id: ETranslations.global_transaction_id,
                        }),
                        renderItem({ item }) {
                          return accountUtils.shortenAddress({
                            address: item.id,
                          });
                        },
                      },
                    ]
                  : undefined
              }
            />
          ) : null}
        </PageFrame>
      </Page.Body>
    </Page>
  );
};

export default ClaimOptions;
