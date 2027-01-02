import { useCallback, useEffect, useMemo } from 'react';

import { useRoute } from '@react-navigation/core';
import { useIntl } from 'react-intl';
import { StyleSheet } from 'react-native';

import type { IKeyOfIcons } from '@onekeyhq/components';
import {
  Icon,
  Image,
  Page,
  SizableText,
  Spinner,
  Toast,
  XStack,
  YStack,
} from '@onekeyhq/components';
import { HELP_CENTER_URL } from '@onekeyhq/shared/src/config/appConfig';
import {
  EExchangeId,
  type IExchangeConfig,
} from '@onekeyhq/shared/src/consts/exchangeConsts';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import { defaultLogger } from '@onekeyhq/shared/src/logger/logger';
import platformEnv from '@onekeyhq/shared/src/platformEnv';
import type { IModalReceiveParamList } from '@onekeyhq/shared/src/routes';
import { EModalReceiveRoutes, EModalRoutes } from '@onekeyhq/shared/src/routes';
import { EModalSwapRoutes } from '@onekeyhq/shared/src/routes/swap';
import accountUtils from '@onekeyhq/shared/src/utils/accountUtils';
import networkUtils from '@onekeyhq/shared/src/utils/networkUtils';
import openUrlUtils, {
  openFiatCryptoUrl,
  openUrlExternal,
  openUrlInDiscovery,
} from '@onekeyhq/shared/src/utils/openUrlUtils';
import { EAccountSelectorSceneName } from '@onekeyhq/shared/types';
import { EHeadlessBuyEntry } from '@onekeyhq/shared/types/fiatCrypto';
import {
  ESwapSource,
  ESwapTabSwitchType,
} from '@onekeyhq/shared/types/swap/types';
import type { IToken } from '@onekeyhq/shared/types/token';

import backgroundApiProxy from '../../../background/instance/backgroundApiProxy';
import { AccountSelectorProviderMirror } from '../../../components/AccountSelector';
import { useKeylessSunset } from '../../../components/KeylessWallet/useKeylessSunset';
import { ListItem } from '../../../components/ListItem';
import { blockIfWalletLocalSecretEnvelopeUnavailable } from '../../../components/LocalSecretEnvelopeRecovery/walletLocalSecretEnvelopeGuard';
import { useReviewControl } from '../../../components/ReviewControl';
import useAppNavigation from '../../../hooks/useAppNavigation';
import { useExchangeAppDetection } from '../../../hooks/useExchangeAppDetection';
import { usePromiseResult } from '../../../hooks/usePromiseResult';
import { useActiveAccount } from '../../../states/jotai/contexts/accountSelector';
import {
  blockIfKeylessSunset,
  getKeylessDestinationWalletId,
} from '../../../utils/botWalletAccountUtils';
import { showBotWalletDisabledToast } from '../../../utils/botWalletDisabledToast';
import {
  getFiatCryptoWidget,
  tryOpenHeadlessBuy,
} from '../../FiatCrypto/utils/openFiatCryptoOrHeadless';
import { HomeTokenListProviderMirror } from '../../Home/components/HomeTokenListProvider/HomeTokenListProviderMirror';
import { WalletActionBuy } from '../../Home/components/WalletActions/WalletActionBuy';
import { WalletActionReceive } from '../../Home/components/WalletActions/WalletActionReceive';
import { useReceiveStockTopUpSwap } from '../hooks/useReceiveStockTopUpSwap';
import { ReceiveTestIDs } from '../testIDs';
import { resolveReceiveExchangeDestination } from '../utils/receiveNetworkSwitchUtils';

import type { IListItemProps } from '../../../components/ListItem';
import type { RouteProp } from '@react-navigation/core';
import type { ImageSourcePropType } from 'react-native';

const EXCHANGE_LOGOS: Record<EExchangeId, ImageSourcePropType> = {
  [EExchangeId.Binance]: require('@onekeyhq/shared/src/assets/wallet/external/logo/logo_binance.png'),
  [EExchangeId.OKX]: require('@onekeyhq/shared/src/assets/wallet/external/logo/logo_okx.png'),
  [EExchangeId.Coinbase]: require('@onekeyhq/shared/src/assets/wallet/external/logo/logo_coinbase.png'),
};

function ReceiveOptions({
  icon,
  title,
  subtitle,
  loading,
  disabled,
  ...props
}: {
  icon: IKeyOfIcons;
  title: string;
  subtitle: IListItemProps['subtitle'];
  loading?: boolean;
} & IListItemProps) {
  return (
    <ListItem
      mx="$0"
      p="$5"
      drillIn
      gap="$4"
      userSelect="none"
      bg="$neutral2"
      borderRadius="$4"
      nativePressableStyle={{ flexShrink: 0 }}
      hoverStyle={{
        bg: '$neutral3',
      }}
      pressStyle={{
        bg: '$neutral4',
      }}
      $platform-native={{
        borderWidth: StyleSheet.hairlineWidth,
        borderColor: '$neutral3',
      }}
      $platform-web={{
        outlineWidth: 1,
        outlineColor: '$neutral3',
        outlineStyle: 'solid',
      }}
      disabled={disabled || loading}
      {...props}
    >
      <YStack bg="$neutral3" p="$2" borderRadius="$full">
        {loading ? (
          <Spinner size="small" />
        ) : (
          <Icon name={icon} color="$iconActive" />
        )}
      </YStack>
      <ListItem.Text gap="$1" flex={1} primary={title} secondary={subtitle} />
    </ListItem>
  );
}

function ReceiveSelectorContent() {
  const intl = useIntl();

  const { sortedExchanges, isExchangeInstalled } = useExchangeAppDetection();

  const showBuyAction = useReviewControl();

  const route =
    useRoute<
      RouteProp<IModalReceiveParamList, EModalReceiveRoutes.ReceiveSelector>
    >();

  // Get active account from context as fallback when route params are not provided
  const {
    activeAccount: { account, network, wallet, indexedAccount },
  } = useActiveAccount({ num: 0 });

  // A token route can belong to Swap or Perps. Never mix its destination
  // with the indexed account selected on Home for a different wallet.
  const destination =
    route.params?.walletId ||
    route.params?.accountId ||
    route.params?.indexedAccountId
      ? route.params
      : {
          walletId: wallet?.id,
          accountId: account?.id,
          indexedAccountId: indexedAccount?.id,
        };
  const { walletId, accountId } = destination;
  const indexedAccountId =
    destination.indexedAccountId ??
    (walletId && walletId === wallet?.id ? indexedAccount?.id : undefined);
  const networkId = route.params?.networkId ?? network?.id;
  const {
    accountId: routeAccountId,
    networkId: routeNetworkId,
    preserveAccountForNetwork,
    token,
    onClose,
    showSwapEntry,
    stockTopUp,
    showDoneButton,
  } = route.params ?? {};
  const showReceiveError = useCallback(() => {
    Toast.error({
      title: intl.formatMessage({ id: ETranslations.global_an_error_occurred }),
    });
  }, [intl]);
  const {
    onPress: handleStockTopUpSwapPress,
    isLoading: isStockTopUpSwapLoading,
  } = useReceiveStockTopUpSwap(stockTopUp, showReceiveError);
  const hasExtraOption = Boolean(showSwapEntry || stockTopUp);

  const { isSunset } = useKeylessSunset();
  const keylessWalletId = getKeylessDestinationWalletId({
    walletId,
    accountId,
    indexedAccountId,
  });
  const isBlocked = isSunset && !!keylessWalletId;
  const blockEntry = useCallback(
    async (scene: 'receive' | 'addMoney', resolvedAccountId?: string) => {
      if (isBlocked) {
        showBotWalletDisabledToast(scene, 'keylessSunset');
        return true;
      }
      return blockIfKeylessSunset(
        { walletId: keylessWalletId, accountId: resolvedAccountId },
        scene,
      );
    },
    [isBlocked, keylessWalletId],
  );

  // Exchanges cannot withdraw to Lightning invoices, so the
  // "receive from exchange" section is hidden on Lightning networks
  const isLightningNetwork = networkUtils.isLightningNetworkByNetworkId(
    token?.networkId ?? networkId,
  );

  const titleNetworkId = token?.networkId ?? networkId;

  // Preset networks resolve synchronously so the title is complete on the
  // first frame; custom and server-delivered networks need a background lookup.
  const presetNetworkName = useMemo(
    () =>
      titleNetworkId
        ? networkUtils.getLocalNetworkInfo(titleNetworkId)?.name
        : undefined,
    [titleNetworkId],
  );

  const { result: resolvedNetworkName } = usePromiseResult(
    async () => {
      if (!token?.symbol || !titleNetworkId || presetNetworkName) {
        return presetNetworkName;
      }
      const titleNetwork =
        await backgroundApiProxy.serviceNetwork.getNetworkSafe({
          networkId: titleNetworkId,
        });
      return titleNetwork?.name;
    },
    [token?.symbol, titleNetworkId, presetNetworkName],
    { initResult: presetNetworkName },
  );

  // With a token param the selector is scoped to one asset, so the title
  // names it together with its chain, e.g. "Receive BNB (BNB Chain)".
  const pageTitle = useMemo(() => {
    if (!token?.symbol) {
      return intl.formatMessage({ id: ETranslations.global_receive });
    }
    const networkName = resolvedNetworkName ?? presetNetworkName;
    return intl.formatMessage(
      { id: ETranslations.receive_token__title },
      {
        token: networkName ? `${token.symbol} (${networkName})` : token.symbol,
      },
    );
  }, [intl, token?.symbol, resolvedNetworkName, presetNetworkName]);

  const navigation = useAppNavigation();

  // Only the support flag is kept from page load. The widget URL is signed
  // for one use and expires, so it is fetched when Buy is pressed.
  const { result: isSupported } = usePromiseResult(async () => {
    if (isBlocked) return false;
    if (accountId && networkId && token) {
      try {
        return await backgroundApiProxy.serviceFiatCrypto.isTokenSupported({
          networkId,
          tokenAddress: token.address,
          accountId,
          type: 'buy',
        });
      } catch (_error) {
        return false;
      }
    }
    return true;
  }, [accountId, networkId, token, isBlocked]);

  const handleReceiveOnPress = useCallback(
    async ({ onPress }: { onPress: () => void }) => {
      if (await blockEntry('receive')) return;
      if (
        await blockIfWalletLocalSecretEnvelopeUnavailable({
          walletId,
          accountId,
        })
      ) {
        return;
      }
      if (await blockEntry('receive')) return;
      if (token) {
        navigation.push(EModalReceiveRoutes.ReceiveToken, {
          networkId,
          accountId,
          walletId,
          token,
          indexedAccountId,
          disableSelector: true,
          source: 'receiveSelector',
          showDoneButton,
        });
      } else {
        onPress();
      }
    },
    [
      blockEntry,
      token,
      accountId,
      networkId,
      walletId,
      indexedAccountId,
      navigation,
      showDoneButton,
    ],
  );

  const handleBuyOnPress = useCallback(
    async ({ onPress }: { onPress: () => void }) => {
      if (await blockEntry('addMoney')) return;
      // Without an account or network the support probe is skipped and
      // reports true, but there is no address to pay out to: the generic buy
      // entry handles that case.
      if (token && isSupported && accountId && networkId) {
        // This branch returns before the WalletActionBuy trigger, which owns
        // the backup gate for the generic entry. Callers may pass an empty
        // walletId, so the owner wallet is derived from the account first.
        const ownerWalletId =
          accountUtils.getWalletIdFromAccountId({ accountId }) ||
          walletId ||
          '';
        if (
          await backgroundApiProxy.serviceAccount.checkIsWalletNotBackedUp({
            walletId: ownerWalletId,
          })
        ) {
          return;
        }
        if (
          await tryOpenHeadlessBuy({
            networkId,
            tokenAddress: token.address,
            accountId,
            walletId: keylessWalletId,
            entryFrom: EHeadlessBuyEntry.ReceiveSelector,
          })
        ) {
          return;
        }
        let url: string | undefined;
        try {
          const widget = await getFiatCryptoWidget({
            walletId: keylessWalletId,
            networkId,
            tokenAddress: token.address,
            accountId,
            type: 'buy',
          });
          if (!widget) return;
          url = widget.url;
        } catch (_error) {
          // Falls back to the generic buy entry below.
        }
        if (url) {
          if (platformEnv.isDesktop || platformEnv.isNative) {
            openFiatCryptoUrl(url);
          } else {
            openUrlExternal(url);
          }
          return;
        }
      }
      onPress();
    },
    [
      blockEntry,
      token,
      isSupported,
      networkId,
      accountId,
      walletId,
      keylessWalletId,
    ],
  );

  const handleSwapOnPress = useCallback(() => {
    if (!token || !token.networkId) {
      return;
    }

    navigation.pushModal(EModalRoutes.SwapModal, {
      screen: EModalSwapRoutes.SwapMainLand,
      params: {
        importNetworkId: token.networkId,
        importToToken: {
          networkId: token.networkId,
          contractAddress: token.address,
          symbol: token.symbol,
          decimals: token.decimals,
          name: token.name,
          logoURI: token.logoURI,
          isNative: token.isNative,
        },
        swapTabSwitchType: ESwapTabSwitchType.SWAP,
        swapSource: ESwapSource.PERP,
      },
    });
  }, [navigation, token]);

  const resolveExchangeDestination = useCallback(
    (selectedToken: IToken) =>
      resolveReceiveExchangeDestination({
        selectedToken,
        networkId,
        accountId,
        indexedAccountId,
        pinnedAccount:
          preserveAccountForNetwork && routeNetworkId && routeAccountId
            ? { networkId: routeNetworkId, accountId: routeAccountId }
            : undefined,
        resolveDefaultAccount: (params) =>
          backgroundApiProxy.serviceToken.getDefaultDeriveTypeAccountId(params),
      }),
    [
      accountId,
      indexedAccountId,
      networkId,
      preserveAccountForNetwork,
      routeAccountId,
      routeNetworkId,
    ],
  );

  const handleBinancePress = useCallback(async () => {
    try {
      const supportedAssets =
        await backgroundApiProxy.serviceToken.getBinanceSupportedAssets();

      if (await blockEntry('receive')) return;
      navigation.push(EModalReceiveRoutes.ReceiveSelectToken, {
        title: intl.formatMessage({ id: ETranslations.global_select_crypto }),
        networkId,
        accountId,
        indexedAccountId,
        closeAfterSelect: false,
        hideDeFiTokens: true,
        aggregateTokenSelectorScreen:
          EModalReceiveRoutes.ReceiveSelectAggregateToken,
        exchangeFilter: {
          exchangeId: EExchangeId.Binance,
          supportedAssets,
        },
        onSelect: async (selectedToken: IToken) => {
          try {
            if (await blockEntry('receive', selectedToken.accountId)) return;
            const { networkId: tokenNetworkId, accountId: tokenAccountId } =
              await resolveExchangeDestination(selectedToken);
            if (await blockEntry('receive', tokenAccountId)) return;
            const accountAddress =
              await backgroundApiProxy.serviceAccount.getAccountAddressForApi({
                accountId: tokenAccountId,
                networkId: tokenNetworkId,
              });

            if (
              !accountAddress ||
              (await blockEntry('receive', tokenAccountId))
            ) {
              return;
            }

            const preOrderResult =
              await backgroundApiProxy.serviceToken.createBinancePreOrder({
                networkId: tokenNetworkId,
                address: accountAddress,
                cryptoCurrency: (
                  selectedToken.commonSymbol ??
                  selectedToken.symbol ??
                  ''
                ).toUpperCase(),
              });

            if (await blockEntry('receive', tokenAccountId)) return;
            if (
              !preOrderResult.withdrawWalletAddress ||
              preOrderResult.withdrawWalletAddress.toLowerCase() !==
                accountAddress.toLowerCase()
            ) {
              showReceiveError();
              console.error(
                '[BinanceConnect] Address mismatch detected — expected:',
                accountAddress,
                'got:',
                preOrderResult.withdrawWalletAddress,
              );
              return;
            }

            if (platformEnv.isNative) {
              await openUrlUtils.linkingOpenURL(preOrderResult.redirectUrl);
            } else {
              openUrlExternal(preOrderResult.redirectUrl);
            }

            navigation.popToTop();
          } catch (error) {
            console.error('[BinanceConnect] Pre-order error:', error);
          }
        },
      });
    } catch (error) {
      console.error('[BinanceConnect] Error fetching supported assets:', error);
    }
  }, [
    blockEntry,
    navigation,
    intl,
    networkId,
    accountId,
    indexedAccountId,
    resolveExchangeDestination,
    showReceiveError,
  ]);

  const handleExchangePress = useCallback(
    async (config: IExchangeConfig) => {
      if (await blockEntry('receive')) return;
      if (
        await blockIfWalletLocalSecretEnvelopeUnavailable({
          walletId,
          accountId,
        })
      ) {
        return;
      }
      if (await blockEntry('receive')) return;
      defaultLogger.transaction.receive.clickExchangeEntry({
        exchangeSource: config.id,
        walletType: wallet?.type,
      });
      const isInstalled = isExchangeInstalled(config.id);
      const shouldUseBinancePreOrder =
        !platformEnv.isWebDappMode && (!platformEnv.isNative || isInstalled);

      if (config.id === EExchangeId.Binance && shouldUseBinancePreOrder) {
        await handleBinancePress();
        return;
      }

      if (platformEnv.isNative && isInstalled) {
        navigation.push(EModalReceiveRoutes.ReceiveSelectToken, {
          title: intl.formatMessage({
            id: ETranslations.global_select_crypto,
          }),
          networkId,
          accountId,
          indexedAccountId,
          closeAfterSelect: false,
          hideDeFiTokens: true,
          aggregateTokenSelectorScreen:
            EModalReceiveRoutes.ReceiveSelectAggregateToken,
          onSelect: async (selectedToken: IToken) => {
            if (await blockEntry('receive', selectedToken.accountId)) return;
            const {
              networkId: tokenNetworkId,
              accountId: tokenAccountId,
              isAccountPinned,
            } = await resolveExchangeDestination(selectedToken);
            if (await blockEntry('receive', tokenAccountId)) return;
            const isHardware =
              accountUtils.isHwWallet({ walletId }) ||
              accountUtils.isQrWallet({ walletId });

            if (isHardware) {
              navigation.push(EModalReceiveRoutes.ReceiveToken, {
                networkId: tokenNetworkId,
                accountId: tokenAccountId,
                walletId,
                token: selectedToken,
                indexedAccountId,
                exchangeSource: config.id,
                source: 'exchange',
                disableSelector: isAccountPinned || undefined,
                showDoneButton,
              });
            } else {
              try {
                const address =
                  await backgroundApiProxy.serviceAccount.getAccountAddressForApi(
                    {
                      accountId: tokenAccountId,
                      networkId: tokenNetworkId,
                    },
                  );
                if (!address || (await blockEntry('receive', tokenAccountId)))
                  return;
                navigation.push(EModalReceiveRoutes.ExchangeOpenRedirect, {
                  exchangeSource: config.id,
                  address,
                });
              } catch (_error) {
                showReceiveError();
              }
            }
          },
        });
        return;
      }

      const helpLink = `${HELP_CENTER_URL}/articles/${config.helpArticleId}`;
      if (platformEnv.isDesktop || platformEnv.isNative) {
        openUrlInDiscovery({ url: helpLink });
      } else {
        openUrlExternal(helpLink);
      }
    },
    [
      blockEntry,
      isExchangeInstalled,
      handleBinancePress,
      navigation,
      intl,
      networkId,
      accountId,
      indexedAccountId,
      walletId,
      wallet?.type,
      showDoneButton,
      resolveExchangeDestination,
      showReceiveError,
    ],
  );

  useEffect(() => () => void onClose?.(), [onClose]);

  return (
    <Page
      testID={ReceiveTestIDs.ReceiveSelectorPage}
      scrollEnabled={hasExtraOption}
      scrollProps={
        hasExtraOption
          ? {
              keyboardShouldPersistTaps: 'handled',
            }
          : undefined
      }
    >
      <Page.Header title={pageTitle} />
      <Page.Body pb={hasExtraOption ? '$5' : undefined}>
        <YStack gap="$5" px="$5" pt="$px">
          {showBuyAction ? (
            <WalletActionBuy
              sameModal
              onClose={() => {}}
              source="receiveSelector"
              // This row buys the given token itself; the Home account's
              // address type step would start a second purchase after it.
              withAddressTypeStep={!token && !isBlocked}
              renderTrigger={({ onPress, disabled }) => (
                <ReceiveOptions
                  testID={ReceiveTestIDs.BuyCryptoOption}
                  icon="CurrencyDollarOutline"
                  title={intl.formatMessage({
                    id: ETranslations.global_buy_crypto,
                  })}
                  subtitle={
                    <XStack mt="$1" gap="$1">
                      <YStack
                        h="$5"
                        px="$1.5"
                        borderRadius="$2"
                        borderCurve="continuous"
                        justifyContent="center"
                        alignItems="center"
                        bg="$neutral3"
                      >
                        <Icon
                          name="ApplePayIllus"
                          h="$3"
                          w="$8"
                          color="$icon"
                        />
                      </YStack>
                      <YStack
                        h="$5"
                        px="$1.5"
                        borderRadius="$2"
                        borderCurve="continuous"
                        justifyContent="center"
                        alignItems="center"
                        bg="$neutral3"
                      >
                        <Icon
                          name="GooglePayIllus"
                          h="$3"
                          w="$8"
                          color="$icon"
                        />
                      </YStack>
                      <YStack
                        h="$5"
                        px="$0.5"
                        borderRadius="$2"
                        borderCurve="continuous"
                        justifyContent="center"
                        alignItems="center"
                        bg="$neutral3"
                      >
                        <Icon name="VisaIllus" h="$3" w="$8" color="$icon" />
                      </YStack>
                      <XStack
                        alignItems="center"
                        px="$1"
                        gap="$0.5"
                        bg="$neutral3"
                        borderRadius="$2"
                        borderCurve="continuous"
                      >
                        {Array.from({ length: 3 }).map((_, index) => (
                          <YStack
                            key={index}
                            borderRadius="$full"
                            w={3}
                            h={3}
                            bg="$iconSubdued"
                          />
                        ))}
                      </XStack>
                    </XStack>
                  }
                  onPress={() => handleBuyOnPress({ onPress })}
                  opacity={isBlocked ? 0.5 : undefined}
                  disabled={!isBlocked && (token ? !isSupported : disabled)}
                />
              )}
            />
          ) : null}
          <WalletActionReceive
            sameModal
            source="receiveSelector"
            renderTrigger={({ onPress, disabled }) => (
              <ReceiveOptions
                testID={ReceiveTestIDs.ReceiveFromWalletOption}
                icon="QrCodeOutline"
                title={intl.formatMessage({
                  id: ETranslations.receive_transfer,
                })}
                subtitle={intl.formatMessage({
                  id: ETranslations.receive_transfer_desc,
                })}
                onPress={() =>
                  handleReceiveOnPress({
                    onPress,
                  })
                }
                opacity={isBlocked ? 0.5 : undefined}
                disabled={!isBlocked && disabled}
              />
            )}
          />
          {stockTopUp ? (
            <ReceiveOptions
              testID={ReceiveTestIDs.StockTopUpSwapOption}
              icon="SwitchHorOutline"
              title={intl.formatMessage(
                { id: ETranslations.receive_swap_to_token__title },
                { token: stockTopUp.payToken.symbol },
              )}
              subtitle={intl.formatMessage({
                id: ETranslations.receive_swap_use_other_tokens__desc,
              })}
              loading={isStockTopUpSwapLoading}
              onPress={handleStockTopUpSwapPress}
            />
          ) : null}
          {showSwapEntry && token?.networkId ? (
            <ReceiveOptions
              icon="SwitchHorOutline"
              title={intl.formatMessage({ id: ETranslations.global_trade })}
              subtitle={intl.formatMessage(
                {
                  id: ETranslations.receive_trade_to_token_on_network__desc,
                },
                {
                  token: token.symbol,
                  network:
                    networkUtils.getLocalNetworkInfo(token.networkId)?.name ??
                    '',
                },
              )}
              onPress={handleSwapOnPress}
            />
          ) : null}
          {isLightningNetwork ? null : (
            <YStack
              testID={ReceiveTestIDs.ExchangeList}
              opacity={isBlocked ? 0.5 : undefined}
              bg="$neutral2"
              borderRadius="$4"
              borderCurve="continuous"
              overflow="hidden"
              $platform-native={{
                borderWidth: StyleSheet.hairlineWidth,
                borderColor: '$neutral3',
              }}
              $platform-web={{
                outlineWidth: 1,
                outlineColor: '$neutral3',
                outlineStyle: 'solid',
              }}
              py="$3"
              gap="$1"
            >
              <SizableText
                size="$bodyMdMedium"
                color="$textSubdued"
                px="$5"
                pt="$2"
                pb="$1"
              >
                {intl.formatMessage({
                  id: ETranslations.receive_from_exchange,
                })}
              </SizableText>
              {sortedExchanges.map((config) => (
                <ListItem
                  testID={ReceiveTestIDs.ExchangeItem}
                  key={config.id}
                  drillIn
                  onPress={() => handleExchangePress(config)}
                  gap="$4"
                  nativePressableStyle={{ flexShrink: 0 }}
                  userSelect="none"
                >
                  <Image
                    w="$10"
                    h="$10"
                    borderRadius="$full"
                    source={EXCHANGE_LOGOS[config.id]}
                  />
                  <ListItem.Text flex={1} primary={config.name} />
                </ListItem>
              ))}
              <WalletActionReceive
                sameModal
                source="receiveSelector"
                renderTrigger={({ onPress, disabled }) => (
                  <ListItem
                    drillIn
                    onPress={() => {
                      defaultLogger.transaction.receive.clickExchangeEntry({
                        exchangeSource: 'others',
                        walletType: wallet?.type,
                      });
                      void handleReceiveOnPress({ onPress });
                    }}
                    disabled={!isBlocked && disabled}
                    gap="$4"
                    nativePressableStyle={{ flexShrink: 0 }}
                    userSelect="none"
                  >
                    <YStack
                      w="$10"
                      h="$10"
                      borderRadius="$full"
                      bg="$bgStrong"
                      justifyContent="center"
                      alignItems="center"
                    >
                      <Icon name="BankOutline" color="$iconActive" />
                    </YStack>
                    <ListItem.Text
                      flex={1}
                      primary={intl.formatMessage({
                        id: ETranslations.receive_other_exchanges,
                      })}
                    />
                  </ListItem>
                )}
              />
            </YStack>
          )}
        </YStack>
      </Page.Body>
    </Page>
  );
}

function ReceiveSelector() {
  return (
    <AccountSelectorProviderMirror
      config={{
        sceneName: EAccountSelectorSceneName.home,
        sceneUrl: '',
      }}
      enabledNum={[0]}
    >
      <HomeTokenListProviderMirror>
        <ReceiveSelectorContent />
      </HomeTokenListProviderMirror>
    </AccountSelectorProviderMirror>
  );
}

export default ReceiveSelector;
