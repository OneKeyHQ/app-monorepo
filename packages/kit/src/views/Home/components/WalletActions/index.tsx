import { useCallback } from 'react';
import type { ComponentProps } from 'react';

import { useIntl } from 'react-intl';

import type { IPageNavigationProp, IXStackProps } from '@onekeyhq/components';
import {
  Button,
  Dialog,
  SizableText,
  XStack,
  YStack,
} from '@onekeyhq/components';
import backgroundApiProxy from '@onekeyhq/kit/src/background/instance/backgroundApiProxy';
import { blockIfWalletLocalSecretEnvelopeUnavailable } from '@onekeyhq/kit/src/components/LocalSecretEnvelopeRecovery/walletLocalSecretEnvelopeGuard';
import {
  OptionCard,
  PaymentMethodBadges,
} from '@onekeyhq/kit/src/components/OptionCard';
import { ReviewControl } from '@onekeyhq/kit/src/components/ReviewControl';
import useAppNavigation from '@onekeyhq/kit/src/hooks/useAppNavigation';
import { useBotWalletDeactivatedStatus } from '@onekeyhq/kit/src/hooks/useBotWalletDeactivatedStatus';
import { useHomeBalanceState } from '@onekeyhq/kit/src/hooks/useHomeBalanceState';
import { usePromiseResult } from '@onekeyhq/kit/src/hooks/usePromiseResult';
import { useUserWalletProfile } from '@onekeyhq/kit/src/hooks/useUserWalletProfile';
import { useActiveAccount } from '@onekeyhq/kit/src/states/jotai/contexts/accountSelector';
import { useTokenListStateAtom } from '@onekeyhq/kit/src/states/jotai/contexts/tokenList';
import { useHomeTokenListSnapshot } from '@onekeyhq/kit/src/states/jotai/contexts/tokenList/cells';
import { showBotWalletDisabledToast } from '@onekeyhq/kit/src/utils/botWalletDisabledToast';
import { shouldBlockBotWalletReceive } from '@onekeyhq/kit/src/utils/botWalletStatusUtils';
import { tryOpenHeadlessBuy } from '@onekeyhq/kit/src/views/FiatCrypto/utils/openFiatCryptoOrHeadless';
import { IMPL_XMR } from '@onekeyhq/shared/src/engine/engineConsts';
import LazyLoad from '@onekeyhq/shared/src/lazyLoad';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import { defaultLogger } from '@onekeyhq/shared/src/logger/logger';
import type { IModalSendParamList } from '@onekeyhq/shared/src/routes';
import {
  EModalFiatCryptoRoutes,
  EModalReceiveRoutes,
  EModalRoutes,
  EModalSignatureConfirmRoutes,
} from '@onekeyhq/shared/src/routes';
import accountUtils from '@onekeyhq/shared/src/utils/accountUtils';
import networkUtils from '@onekeyhq/shared/src/utils/networkUtils';
import { openFiatCryptoUrl } from '@onekeyhq/shared/src/utils/openUrlUtils';
import { EHeadlessBuyEntry } from '@onekeyhq/shared/types/fiatCrypto';
import type { IToken } from '@onekeyhq/shared/types/token';

import { useSupportNetworkId } from '../../../FiatCrypto/hooks';
import { HomeTestIDs } from '../../testIDs';

import { RawActions } from './RawActions';
import { useWalletActionConfig } from './useWalletActionConfig';
import { WalletActionBuyMain } from './WalletActionBuyMain';
import { WalletActionMore } from './WalletActionMore';
import { WalletActionPerp } from './WalletActionPerp';
import { WalletActionReceive } from './WalletActionReceive';
import { WalletActionStaking } from './WalletActionStaking';
import { WalletActionSwap } from './WalletActionSwap';

import type { IActionCustomization, IWalletActionType } from './types';
import type {
  HomePrivacyActions,
  IHomePrivacyActionsPresentation,
} from '../HomePrivacyActions';

// Privacy account controls load only for Monero, keeping vault helpers out of startup.
const loadHomePrivacyActions = () =>
  import('../HomePrivacyActions').then((module) => ({
    default: module.HomePrivacyActions,
  }));
const LazyHomePrivacyActions = LazyLoad<
  ComponentProps<typeof HomePrivacyActions>
>(
  loadHomePrivacyActions,
  undefined,
  <RawActions.Placeholder testID={HomeTestIDs.walletActionsLoading} />,
);
// Beside the total, the placeholder takes the row's medium size.
const LazyHomePrivacyActionsInRow = LazyLoad<
  ComponentProps<typeof HomePrivacyActions>
>(
  loadHomePrivacyActions,
  undefined,
  <RawActions.Placeholder
    actionSize="medium"
    testID={HomeTestIDs.walletActionsLoading}
  />,
);

function WalletActionSend({
  customization,
  showButtonStyle,
}: {
  customization?: IActionCustomization;
  showButtonStyle?: boolean;
}) {
  const navigation =
    useAppNavigation<IPageNavigationProp<IModalSendParamList>>();
  const {
    activeAccount: {
      account,
      network,
      wallet,
      deriveInfoItems,
      indexedAccount,
    },
  } = useActiveAccount({ num: 0 });
  // const { selectedAccount } = useSelectedAccount({ num: 0 });
  const intl = useIntl();

  // Snapshot of the home raw list + full fiat map (PULLed from the BG VM,
  // refreshed on each home structure frame). `handleOnSend` reads it in its
  // closure (callback snapshot, red-team C-F5 / R-#4) for the native-balance gas
  // check + the buy-modal fallback params.
  const {
    tokens: allTokens,
    keys: allTokensKeys,
    map,
  } = useHomeTokenListSnapshot();
  const [tokenListState] = useTokenListStateAtom();

  const { result: isBuySupported } = useSupportNetworkId('buy', network?.id);

  const vaultSettings = usePromiseResult(async () => {
    const settings = await backgroundApiProxy.serviceNetwork.getVaultSettings({
      networkId: network?.id ?? '',
    });
    return settings;
  }, [network?.id]).result;
  const { isSoftwareWalletOnlyUser } = useUserWalletProfile();

  const { isBotWallet, isBotWalletDeactivated, isKeylessSunsetWallet } =
    useBotWalletDeactivatedStatus({
      walletId: wallet?.id,
    });
  const isBotWalletReceiveBlocked = shouldBlockBotWalletReceive({
    isBotWallet,
    isBotWalletDeactivated,
  });

  const handleOnSend = useCallback(async () => {
    if (!network) return;

    const sendFlowId = defaultLogger.transaction.send.startNewFlow();

    defaultLogger.wallet.walletActions.actionSend({
      walletType: wallet?.type ?? '',
      networkId: network?.id ?? '',
      source: 'homePage',
      isSoftwareWalletOnlyUser,
    });

    // For multi-token networks, warn if native token balance is zero.
    // User won't be able to pay gas fees for any token transfer.
    if (
      vaultSettings &&
      !vaultSettings.isSingleToken &&
      !vaultSettings.allowZeroFee &&
      !network?.isAllNetworks
    ) {
      const nativeToken = allTokens.find(
        (t) => t.isNative && !t.networkId?.startsWith('onekeyall'),
      );
      const tokenFiat = nativeToken ? map[nativeToken.$key] : undefined;
      const balance = Number(tokenFiat?.balanceParsed ?? '0');
      if (nativeToken && balance <= 0) {
        const symbol = nativeToken.symbol ?? '';
        const logZeroGas = (
          action: 'shown' | 'receive' | 'buy' | 'continue',
        ) => {
          defaultLogger.wallet.walletActions.zeroNativeBalanceDialog({
            action,
            networkId: network.id,
            tokenSymbol: symbol,
            walletType: wallet?.type ?? '',
            sendFlowId,
          });
        };
        logZeroGas('shown');
        const confirmed = await new Promise<boolean>((resolve) => {
          let resolved = false;
          const safeResolve = (value: boolean) => {
            if (!resolved) {
              resolved = true;
              resolve(value);
            }
          };
          const claimChoice = (value: boolean) => {
            if (resolved) {
              return false;
            }
            safeResolve(value);
            return true;
          };
          const dialogRef = Dialog.show({
            icon: 'GasOutline',
            title: intl.formatMessage(
              {
                id: ETranslations.insufficient_native_for_network_fees__msg,
              },
              { symbol },
            ),
            renderContent: (
              <YStack gap="$5">
                <OptionCard
                  icon="ArrowBottomOutline"
                  title={intl.formatMessage({
                    id: ETranslations.global_receive,
                  })}
                  subtitle={intl.formatMessage({
                    id: ETranslations.receive_from_another_wallet_desc,
                  })}
                  opacity={isBotWalletReceiveBlocked ? 0.5 : 1}
                  onPress={async () => {
                    if (isBotWalletReceiveBlocked) {
                      if (isKeylessSunsetWallet) {
                        showBotWalletDisabledToast('receive', {
                          isKeylessSunset: true,
                        });
                      } else {
                        showBotWalletDisabledToast('receive');
                      }
                      return;
                    }
                    if (
                      await blockIfWalletLocalSecretEnvelopeUnavailable({
                        walletId: wallet?.id,
                        accountId: account?.id,
                        presentDialog: async (show) => {
                          if (!claimChoice(false)) {
                            return;
                          }
                          await dialogRef.close();
                          show();
                        },
                      })
                    ) {
                      return;
                    }
                    if (!claimChoice(false)) {
                      return;
                    }
                    logZeroGas('receive');
                    void dialogRef.close();
                    navigation.pushModal(EModalRoutes.ReceiveModal, {
                      screen: EModalReceiveRoutes.ReceiveSelector,
                    });
                  }}
                />
                {isBuySupported ? (
                  <OptionCard
                    icon="CurrencyDollarOutline"
                    title={intl.formatMessage({
                      id: ETranslations.global_buy,
                    })}
                    subtitle={<PaymentMethodBadges />}
                    opacity={isBotWalletReceiveBlocked ? 0.5 : 1}
                    onPress={async () => {
                      if (isBotWalletReceiveBlocked) {
                        if (isKeylessSunsetWallet) {
                          showBotWalletDisabledToast('addMoney', {
                            isKeylessSunset: true,
                          });
                        } else {
                          showBotWalletDisabledToast('addMoney');
                        }
                        return;
                      }
                      if (
                        await blockIfWalletLocalSecretEnvelopeUnavailable({
                          walletId: wallet?.id,
                          accountId: account?.id,
                          presentDialog: async (show) => {
                            if (!claimChoice(false)) {
                              return;
                            }
                            await dialogRef.close();
                            show();
                          },
                        })
                      ) {
                        return;
                      }
                      if (!claimChoice(false)) {
                        return;
                      }
                      logZeroGas('buy');
                      void dialogRef.close();
                      try {
                        if (
                          await tryOpenHeadlessBuy({
                            networkId: network.id,
                            tokenAddress: '',
                            accountId: account?.id ?? '',
                            entryFrom:
                              EHeadlessBuyEntry.HomeInsufficientGasDialog,
                          })
                        ) {
                          return;
                        }
                        const { url } =
                          await backgroundApiProxy.serviceFiatCrypto.generateWidgetUrl(
                            {
                              networkId: network.id,
                              tokenAddress: '',
                              accountId: account?.id ?? '',
                              type: 'buy',
                            },
                          );
                        if (url) {
                          openFiatCryptoUrl(url);
                        }
                      } catch {
                        navigation.pushModal(EModalRoutes.FiatCryptoModal, {
                          screen: EModalFiatCryptoRoutes.BuyModal,
                          params: {
                            networkId: network.id,
                            accountId: account?.id ?? '',
                            tokens: allTokens,
                            map,
                          },
                        });
                      }
                    }}
                  />
                ) : null}
                <Button
                  testID={HomeTestIDs.walletActionsZeroGasContinueBtn}
                  variant="tertiary"
                  size="large"
                  mx="$0"
                  py="$2"
                  onPress={() => {
                    logZeroGas('continue');
                    safeResolve(true);
                    void dialogRef.close();
                  }}
                >
                  {intl.formatMessage({
                    id: ETranslations.global_continue,
                  })}
                </Button>
              </YStack>
            ),
            showFooter: false,
            onClose: () => {
              safeResolve(false);
            },
          });
        });
        if (!confirmed) return;
      }
    }

    if (vaultSettings?.isSingleToken) {
      const nativeToken = await backgroundApiProxy.serviceToken.getNativeToken({
        networkId: network.id,
        accountId: account?.id ?? '',
      });
      if (
        nativeToken &&
        deriveInfoItems.length > 1 &&
        !accountUtils.isOthersWallet({ walletId: wallet?.id ?? '' })
      ) {
        let availableAccountId;
        try {
          const defaultDeriveType =
            await backgroundApiProxy.serviceNetwork.getGlobalDeriveTypeOfNetwork(
              {
                networkId: network.id,
              },
            );
          const { accounts } =
            await backgroundApiProxy.serviceAccount.getAccountsByIndexedAccounts(
              {
                indexedAccountIds: [indexedAccount?.id ?? ''],
                networkId: network.id,
                deriveType: defaultDeriveType,
              },
            );
          availableAccountId = accounts?.[0]?.id;
        } catch (_e) {
          const { networkAccounts } =
            await backgroundApiProxy.serviceAccount.getNetworkAccountsInSameIndexedAccountIdWithDeriveTypes(
              {
                networkId: network.id,
                indexedAccountId: indexedAccount?.id ?? '',
                excludeEmptyAccount: true,
              },
            );
          availableAccountId = networkAccounts.find((item) => item.account)
            ?.account?.id;
        }

        navigation.pushModal(EModalRoutes.SignatureConfirmModal, {
          screen: EModalSignatureConfirmRoutes.TxDataInput,
          params: {
            accountId: availableAccountId ?? account?.id ?? '',
            networkId: network.id,
            isNFT: false,
            token: nativeToken,
          },
        });
      } else {
        navigation.pushModal(EModalRoutes.SignatureConfirmModal, {
          screen: EModalSignatureConfirmRoutes.TxDataInput,
          params: {
            accountId: account?.id ?? '',
            networkId: network.id,
            isNFT: false,
            token: nativeToken,
          },
        });
      }

      return;
    }

    navigation.pushModal(EModalRoutes.SignatureConfirmModal, {
      screen: EModalSignatureConfirmRoutes.TxSelectToken,
      params: {
        hideZeroBalanceTokens: true,
        keepDefaultZeroBalanceTokens: false,
        showDeFiTokenSwitch: true,
        aggregateTokenSelectorScreen:
          EModalSignatureConfirmRoutes.TxSelectAggregateToken,
        title: intl.formatMessage({ id: ETranslations.global_select_crypto }),
        searchPlaceholder: intl.formatMessage({
          id: ETranslations.global_search_asset,
        }),
        networkId: network.id,
        accountId: account?.id ?? '',
        isAllNetworks: network.isAllNetworks,
        tokens: {
          data: allTokens,
          keys: allTokensKeys,
          map,
        },
        tokenListState,
        closeAfterSelect: false,
        onSelect: async (token: IToken) => {
          const settings =
            await backgroundApiProxy.serviceNetwork.getVaultSettings({
              networkId: token.networkId ?? '',
            });

          if (
            settings.mergeDeriveAssetsEnabled &&
            network.isAllNetworks &&
            !accountUtils.isOthersWallet({ walletId: wallet?.id ?? '' })
          ) {
            const defaultDeriveType =
              await backgroundApiProxy.serviceNetwork.getGlobalDeriveTypeOfNetwork(
                {
                  networkId: token.networkId ?? '',
                },
              );
            const { accounts } =
              await backgroundApiProxy.serviceAccount.getAccountsByIndexedAccounts(
                {
                  indexedAccountIds: [indexedAccount?.id ?? ''],
                  networkId: token.networkId ?? '',
                  deriveType: defaultDeriveType,
                },
              );

            navigation.push(EModalSignatureConfirmRoutes.TxDataInput, {
              accountId: accounts?.[0]?.id ?? account?.id ?? '',
              networkId: token.networkId ?? network.id,
              isNFT: false,
              token,
              isAllNetworks: network?.isAllNetworks,
            });

            return;
          }

          navigation.push(EModalSignatureConfirmRoutes.TxDataInput, {
            accountId: token.accountId ?? account?.id ?? '',
            networkId: token.networkId ?? network.id,
            isNFT: false,
            token,
            isAllNetworks: network?.isAllNetworks,
          });
        },
      },
    });
  }, [
    network,
    wallet?.type,
    wallet?.id,
    account?.id,
    vaultSettings,
    navigation,
    intl,
    allTokens,
    allTokensKeys,
    map,
    tokenListState,
    deriveInfoItems.length,
    indexedAccount?.id,
    isSoftwareWalletOnlyUser,
    isBuySupported,
    isBotWalletReceiveBlocked,
    isKeylessSunsetWallet,
  ]);

  return (
    <RawActions.Send
      onPress={customization?.onPress || handleOnSend}
      disabled={customization?.disabled ?? vaultSettings?.disabledSendAction}
      label={
        customization?.labelId
          ? intl.formatMessage({ id: customization.labelId })
          : undefined
      }
      icon={customization?.icon}
      showButtonStyle={showButtonStyle}
      trackID="wallet-send"
      testID={HomeTestIDs.sendButton}
    />
  );
}

function WalletActionsContent({
  inBalanceRow = false,
  ...rest
}: IXStackProps & {
  // Wide desktop: the row sits at the right of the total, at the medium
  // (38) size, and the empty state drops its "add money to get started" line.
  inBalanceRow?: boolean;
}) {
  const intl = useIntl();
  const { config, getActionCustomization } = useWalletActionConfig();
  const balanceState = useHomeBalanceState();
  const actionSize = inBalanceRow ? 'medium' : 'large';

  // No source knows this owner yet (first visit of a never-loaded account, or
  // a wallet switch that reset the sticky fallback): keep the row's footprint
  // with a loading placeholder rather than guess a state or blank the band.
  if (balanceState === 'unknown') {
    return (
      <RawActions.Placeholder
        {...rest}
        actionSize={actionSize}
        testID={HomeTestIDs.walletActionsLoading}
      />
    );
  }

  const renderActionComponent = (actionType: IWalletActionType) => {
    const customization = getActionCustomization(actionType);

    switch (actionType) {
      case 'send':
        return <WalletActionSend key="send" customization={customization} />;
      case 'receive':
        return (
          <WalletActionReceive
            key="receive"
            customization={customization}
            useSelector
            variant="home_full_row"
          />
        );
      case 'buy':
        return (
          <ReviewControl key="buy">
            <WalletActionBuyMain customization={customization} />
          </ReviewControl>
        );
      case 'swap':
        return <WalletActionSwap key="swap" customization={customization} />;
      case 'perp':
        return <WalletActionPerp key="perp" customization={customization} />;
      case 'staking':
        return (
          <WalletActionStaking key="staking" customization={customization} />
        );
      default:
        return null;
    }
  };

  const rawActionsLayout = {
    justifyContent: 'flex-start',
    gap: '$2.5',
    $gtSm: {
      flexDirection: 'row',
      justifyContent: 'flex-start',
      gap: '$2.5',
    },
  } as const;

  if (balanceState === 'positive') {
    return (
      <RawActions {...rest} {...rawActionsLayout} actionSize={actionSize}>
        {config.mainActions.map(renderActionComponent).filter(Boolean)}
        <WalletActionMore />
      </RawActions>
    );
  }

  const addMoneyActions = (
    <RawActions {...rawActionsLayout} actionSize={actionSize}>
      <WalletActionReceive
        key="receive"
        useSelector
        variant="home_add_money"
        renderTrigger={({ onPress, disabled, allowPressWhenDisabled }) => (
          <Button
            flex={1}
            size={actionSize}
            variant="primary"
            icon="PlusLargeOutline"
            onPress={onPress}
            disabled={disabled && !allowPressWhenDisabled}
            opacity={disabled && allowPressWhenDisabled ? 0.4 : undefined}
            testID={HomeTestIDs.addMoneyButton}
            // In the balance row the button is as wide as its label.
            $gtSm={{
              flex: 0,
              alignSelf: 'flex-start',
              minWidth: inBalanceRow ? undefined : 200,
            }}
          >
            {intl.formatMessage({ id: ETranslations.global_add_money })}
          </Button>
        )}
      />
      <WalletActionMore iconOnly />
    </RawActions>
  );

  if (inBalanceRow) {
    return <XStack {...rest}>{addMoneyActions}</XStack>;
  }

  return (
    <YStack {...rest} gap="$3">
      <SizableText size="$bodyMd" color="$textSubdued">
        {intl.formatMessage({ id: ETranslations.add_money_to_get_started })}
      </SizableText>
      {addMoneyActions}
    </YStack>
  );
}

function WalletActions({
  inBalanceRow,
  onPresentationChange,
  ...props
}: IXStackProps & {
  inBalanceRow?: boolean;
  onPresentationChange?: (
    presentation: IHomePrivacyActionsPresentation,
  ) => void;
}) {
  const {
    activeAccount: { network },
  } = useActiveAccount({ num: 0 });
  if (
    !network?.id ||
    network.isAllNetworks ||
    networkUtils.getNetworkImpl({ networkId: network.id }) !== IMPL_XMR
  ) {
    return <WalletActionsContent inBalanceRow={inBalanceRow} {...props} />;
  }
  if (inBalanceRow) {
    // The row places this wrapper, so the placeholder that stands in while
    // the controls load sits where the actions will.
    return (
      <XStack {...props}>
        <LazyHomePrivacyActionsInRow
          inBalanceRow
          onPresentationChange={onPresentationChange}
        >
          <WalletActionsContent inBalanceRow />
        </LazyHomePrivacyActionsInRow>
      </XStack>
    );
  }
  return (
    <LazyHomePrivacyActions
      {...props}
      onPresentationChange={onPresentationChange}
    >
      <WalletActionsContent {...props} />
    </LazyHomePrivacyActions>
  );
}

export { WalletActions };
