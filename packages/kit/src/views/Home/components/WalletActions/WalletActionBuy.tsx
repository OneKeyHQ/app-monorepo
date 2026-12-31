import type { ReactElement } from 'react';
import { useCallback, useMemo } from 'react';

import { useIntl } from 'react-intl';

import { ActionList } from '@onekeyhq/components';
import backgroundApiProxy from '@onekeyhq/kit/src/background/instance/backgroundApiProxy';
import AddressTypeSelector from '@onekeyhq/kit/src/components/AddressTypeSelector/AddressTypeSelector';
import { useBotWalletDeactivatedStatus } from '@onekeyhq/kit/src/hooks/useBotWalletDeactivatedStatus';
import { usePromiseResult } from '@onekeyhq/kit/src/hooks/usePromiseResult';
import { useUserWalletProfile } from '@onekeyhq/kit/src/hooks/useUserWalletProfile';
import { useActiveAccount } from '@onekeyhq/kit/src/states/jotai/contexts/accountSelector';
import { useHomeTokenListSnapshot } from '@onekeyhq/kit/src/states/jotai/contexts/tokenList/cells';
import { blockIfKeylessSunset } from '@onekeyhq/kit/src/utils/botWalletAccountUtils';
import { showBotWalletDisabledToast } from '@onekeyhq/kit/src/utils/botWalletDisabledToast';
import { useFiatCrypto } from '@onekeyhq/kit/src/views/FiatCrypto/hooks';
import {
  getFiatCryptoWidget,
  tryOpenHeadlessBuy,
} from '@onekeyhq/kit/src/views/FiatCrypto/utils/openFiatCryptoOrHeadless';
import { WALLET_TYPE_WATCHING } from '@onekeyhq/shared/src/consts/dbConsts';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import { defaultLogger } from '@onekeyhq/shared/src/logger/logger';
import type { IWalletActionBaseParams } from '@onekeyhq/shared/src/logger/scopes/wallet/scenes/walletActions';
import platformEnv from '@onekeyhq/shared/src/platformEnv';
import accountUtils from '@onekeyhq/shared/src/utils/accountUtils';
import {
  openFiatCryptoUrl,
  openUrlExternal,
} from '@onekeyhq/shared/src/utils/openUrlUtils';
import type { INetworkAccount } from '@onekeyhq/shared/types/account';
import { EHeadlessBuyEntry } from '@onekeyhq/shared/types/fiatCrypto';

export function WalletActionBuy({
  onClose,
  renderTrigger,
  source,
  sameModal,
  withAddressTypeStep = true,
}: {
  onClose: () => void;
  renderTrigger?: (props: {
    onPress: () => void;
    disabled: boolean;
  }) => ReactElement;
  source?: IWalletActionBaseParams['source'];
  sameModal?: boolean;
  // Off when the trigger buys something other than this account's native
  // token, so pressing it never also runs the address type step.
  withAddressTypeStep?: boolean;
}) {
  const {
    activeAccount: { network, account, wallet, vaultSettings, indexedAccount },
  } = useActiveAccount({ num: 0 });
  const { isSupported: isBuySupported, handleFiatCrypto: handleBuyFiatCrypto } =
    useFiatCrypto({
      networkId: network?.id ?? '',
      accountId: account?.id ?? '',
      fiatCryptoType: 'buy',
    });
  const {
    isSupported: isSellSupported,
    handleFiatCrypto: handleSellFiatCrypto,
  } = useFiatCrypto({
    networkId: network?.id ?? '',
    accountId: account?.id ?? '',
    fiatCryptoType: 'sell',
  });

  const intl = useIntl();

  const { map } = useHomeTokenListSnapshot();

  const { result: nativeToken } = usePromiseResult(
    () =>
      backgroundApiProxy.serviceToken.getNativeToken({
        networkId: network?.id ?? '',
        accountId: account?.id ?? '',
      }),
    [network?.id, account?.id],
  );

  const { blockReason } = useBotWalletDeactivatedStatus({
    walletId: wallet?.id,
  });
  const isAddMoneyBlockedByBotWallet = !!blockReason;

  const shouldOpenSellForBotWallet =
    isAddMoneyBlockedByBotWallet && isSellSupported;

  const isBuyAndSellDisabled = useMemo(() => {
    if (wallet?.type === WALLET_TYPE_WATCHING && !platformEnv.isDev) {
      return true;
    }

    if (!isBuySupported && !isSellSupported) {
      return true;
    }

    if (isAddMoneyBlockedByBotWallet && !isSellSupported) {
      return true;
    }

    return false;
  }, [
    isBuySupported,
    isSellSupported,
    wallet?.type,
    isAddMoneyBlockedByBotWallet,
  ]);

  const { isSoftwareWalletOnlyUser } = useUserWalletProfile();
  const handleBuyToken = useCallback(async () => {
    if (blockReason && !shouldOpenSellForBotWallet) {
      showBotWalletDisabledToast('addMoney', blockReason);
      return;
    }
    if (isBuyAndSellDisabled) return;

    if (
      await backgroundApiProxy.serviceAccount.checkIsWalletNotBackedUp({
        walletId: wallet?.id ?? '',
      })
    ) {
      return;
    }

    if (
      !shouldOpenSellForBotWallet &&
      (await blockIfKeylessSunset({
        walletId: wallet?.id,
        accountId: account?.id,
      }))
    ) {
      return;
    }
    defaultLogger.wallet.walletActions.actionBuy({
      walletType: wallet?.type ?? '',
      networkId: network?.id ?? '',
      source: source ?? 'homePage',
      isSoftwareWalletOnlyUser,
    });

    if (shouldOpenSellForBotWallet) {
      handleSellFiatCrypto({ sameModal });
    } else {
      handleBuyFiatCrypto({ sameModal });
    }
    onClose();
  }, [
    blockReason,
    account?.id,
    shouldOpenSellForBotWallet,
    isBuyAndSellDisabled,
    handleBuyFiatCrypto,
    handleSellFiatCrypto,
    network,
    wallet,
    isSoftwareWalletOnlyUser,
    onClose,
    source,
    sameModal,
  ]);

  if (
    withAddressTypeStep &&
    isBuySupported &&
    !network?.isAllNetworks &&
    !accountUtils.isOthersWallet({ walletId: wallet?.id ?? '' }) &&
    vaultSettings?.mergeDeriveAssetsEnabled &&
    nativeToken &&
    !isBuyAndSellDisabled &&
    !shouldOpenSellForBotWallet
  ) {
    return (
      <AddressTypeSelector
        whenCollapsed="skip"
        placement="bottom-end"
        offset={{
          crossAxis: -16,
        }}
        walletId={wallet?.id ?? ''}
        networkId={network?.id ?? ''}
        indexedAccountId={indexedAccount?.id ?? ''}
        renderSelectorTrigger={
          renderTrigger ? (
            renderTrigger({
              disabled: isBuyAndSellDisabled,
              onPress: () => {},
            })
          ) : (
            <ActionList.Item
              trackID="wallet-buy"
              icon="CurrencyDollarOutline"
              label={intl.formatMessage({ id: ETranslations.buy_and_sell })}
              disabled={isBuyAndSellDisabled}
              onClose={() => {}}
              onPress={() => {}}
            />
          )
        }
        tokenMap={map}
        onSelect={async ({
          account: a,
        }: {
          account: INetworkAccount | undefined;
        }) => {
          if (
            await blockIfKeylessSunset({
              walletId: wallet?.id,
              accountId: a?.id,
            })
          )
            return;
          defaultLogger.wallet.walletActions.buyStarted({
            tokenAddress: nativeToken.address,
            tokenSymbol: nativeToken.symbol,
            networkID: network?.id ?? '',
          });
          if (
            await tryOpenHeadlessBuy({
              networkId: network?.id ?? '',
              tokenAddress: nativeToken.address,
              accountId: a?.id ?? '',
              walletId: wallet?.id,
              entryFrom: EHeadlessBuyEntry.HomeWalletAction,
            })
          ) {
            return;
          }
          const widget = await getFiatCryptoWidget({
            walletId: wallet?.id,
            networkId: network?.id ?? '',
            tokenAddress: nativeToken.address,
            accountId: a?.id ?? '',
            type: 'buy',
          });
          if (!widget?.url) return;
          const { url } = widget;
          if (platformEnv.isDesktop || platformEnv.isNative) {
            openFiatCryptoUrl(url);
          } else {
            openUrlExternal(url);
            onClose();
          }
        }}
        doubleConfirm
      />
    );
  }

  if (renderTrigger) {
    return renderTrigger({
      disabled: isBuyAndSellDisabled,
      onPress: handleBuyToken,
    });
  }

  return (
    <ActionList.Item
      trackID="wallet-buy"
      icon="CurrencyDollarOutline"
      label={intl.formatMessage({ id: ETranslations.buy_and_sell })}
      onClose={() => {}}
      onPress={handleBuyToken}
      disabled={isBuyAndSellDisabled}
      allowPressWhenDisabled={
        isAddMoneyBlockedByBotWallet === true
          ? !shouldOpenSellForBotWallet
          : undefined
      }
    />
  );
}
