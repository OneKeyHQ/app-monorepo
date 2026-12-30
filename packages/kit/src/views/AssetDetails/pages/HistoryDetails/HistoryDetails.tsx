import { Fragment, useCallback, useEffect, useMemo, useRef } from 'react';
import type { ReactNode } from 'react';

import { useRoute } from '@react-navigation/core';
import BigNumber from 'bignumber.js';
import { isEmpty, isNil } from 'lodash';
import { useIntl } from 'react-intl';

import {
  Badge,
  Button,
  Divider,
  Icon,
  Page,
  SizableText,
  Spinner,
  Stack,
  XStack,
  YStack,
} from '@onekeyhq/components';
import type { IDecodedTxExtraAlgo } from '@onekeyhq/core/src/chains/algo/types';
import type { IDecodedTxExtraCosmos } from '@onekeyhq/core/src/chains/cosmos/types';
import type { IEncodedTxEvm } from '@onekeyhq/core/src/chains/evm/types';
import type { IDecodedTxExtraLightning } from '@onekeyhq/core/src/chains/lightning/types';
import type { IDecodedTxExtraStellar } from '@onekeyhq/core/src/chains/stellar/types';
import type { IDecodedTxExtraTon } from '@onekeyhq/core/src/chains/ton/types';
import type { IDecodedTxExtraXrp } from '@onekeyhq/core/src/chains/xrp/types';
import backgroundApiProxy from '@onekeyhq/kit/src/background/instance/backgroundApiProxy';
import { AddressInfo } from '@onekeyhq/kit/src/components/AddressInfo';
import { ListItem } from '@onekeyhq/kit/src/components/ListItem';
import NumberSizeableTextWrapper from '@onekeyhq/kit/src/components/NumberSizeableTextWrapper';
import { Token } from '@onekeyhq/kit/src/components/Token';
import {
  MAX_DISPLAYED_TRANSFERS,
  formatIndexedHistoryTitle,
  formatTransferOverflowLabel,
} from '@onekeyhq/kit/src/components/TxAction/consts';
import { SpeedUpAction } from '@onekeyhq/kit/src/components/TxHistoryListView/SpeedUpAction';
import { ZcashMemo } from '@onekeyhq/kit/src/components/ZcashMemo';
import { useAccountData } from '@onekeyhq/kit/src/hooks/useAccountData';
import useAppNavigation from '@onekeyhq/kit/src/hooks/useAppNavigation';
import { usePromiseResult } from '@onekeyhq/kit/src/hooks/usePromiseResult';
import { useReplaceTx } from '@onekeyhq/kit/src/hooks/useReplaceTx';
import {
  openExplorerAddressUrl,
  openTransactionDetailsUrl,
} from '@onekeyhq/kit/src/utils/explorerUtils';
import {
  resolvePrivacyChainEndpointDisplay,
  toPrivacyChainLocalWalletDisplay,
} from '@onekeyhq/kit/src/utils/privacyChainEndpointLabel';
import { withBrowserProvider } from '@onekeyhq/kit/src/views/Discovery/pages/Browser/WithBrowserProvider';
import { useConfirmModalSize } from '@onekeyhq/kit/src/views/SignatureConfirm/components/ConfirmSheet/ConfirmModalSize';
import { formatTronResources } from '@onekeyhq/kit/src/views/SignatureConfirm/components/SignatureConfirmExtraInfo/ExtraInfoTron/tronResourcesText';
import {
  formatMockMessage,
  getStarknetHistoryOperationTitle,
  getStarknetPrivateTransferEnds,
  readStarknetPrivacyBlock,
} from '@onekeyhq/kit/src/views/StarknetPrivacy/utils/starknetPrivacyUtils';
import {
  isPrivateSendHistoryTx,
  maybeOpenPrivateSendHistoryDetail,
} from '@onekeyhq/kit/src/views/Swap/utils/privateSendHistory';
import {
  getDevSettingsNewConfirmLayout,
  useCurrencyPersistAtom,
  useDevSettingsPersistAtom,
  useSettingsPersistAtom,
} from '@onekeyhq/kit-bg/src/states/jotai/atoms';
import { getNetworkIdsMap } from '@onekeyhq/shared/src/config/networkIds';
import {
  POLLING_DEBOUNCE_INTERVAL,
  POLLING_INTERVAL_FOR_HISTORY,
} from '@onekeyhq/shared/src/consts/walletConsts';
import {
  IMPL_ADA,
  IMPL_ALGO,
  IMPL_COSMOS,
  IMPL_DNX,
  IMPL_DOT,
  IMPL_LIGHTNING,
  IMPL_LIGHTNING_TESTNET,
  IMPL_SOL,
  IMPL_STARKNET,
  IMPL_STELLAR,
  IMPL_TON,
  IMPL_TRON,
  IMPL_XMR,
  IMPL_XRP,
} from '@onekeyhq/shared/src/engine/engineConsts';
import {
  EAppEventBusNames,
  appEventBus,
} from '@onekeyhq/shared/src/eventBus/appEventBus';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import type { IModalAssetDetailsParamList } from '@onekeyhq/shared/src/routes/assetDetails';
import { EModalAssetDetailRoutes } from '@onekeyhq/shared/src/routes/assetDetails';
import accountUtils from '@onekeyhq/shared/src/utils/accountUtils';
import { getHistoryFeeDisplayValues } from '@onekeyhq/shared/src/utils/historyFeeUtils';
import {
  buildAddressMapInfoKey,
  convertHistoryTxFiatCurrency,
  getHistoryNativeSymbol,
  getHistoryTxDetailInfo,
  getUtxoHistoryOwnAddress,
  hasIndexedTokenTransfers,
  setHistoryNativeSymbol,
} from '@onekeyhq/shared/src/utils/historyUtils';
import networkUtils from '@onekeyhq/shared/src/utils/networkUtils';
import {
  collectPrivacyChainOwnAddresses,
  getPrivacyChainEndpointFlow,
  getPrivacyChainPublicDisplayFlow,
} from '@onekeyhq/shared/src/utils/privacyChainDisplayUtils';
import type { IPrivacyChainEndpointItem } from '@onekeyhq/shared/src/utils/privacyChainDisplayUtils';
import {
  swrCacheNamespaces,
  swrCacheUtils,
  swrKeys,
} from '@onekeyhq/shared/src/utils/swrCacheUtils';
import {
  collectDecodedTxInvolvedAddresses,
  getStakingActionLabel,
} from '@onekeyhq/shared/src/utils/txActionUtils';
import type { IAddressInfo } from '@onekeyhq/shared/types/address';
import type { IAccountHistoryTx } from '@onekeyhq/shared/types/history';
import {
  EHistoryTxDetailsBlock,
  EOnChainHistoryTxStatus,
  EOnChainHistoryTxType,
} from '@onekeyhq/shared/types/history';
import { ENotificationPushMessageAckAction } from '@onekeyhq/shared/types/notification';
import type {
  IDecodedTxActionTokenApprove,
  IDecodedTxTransferInfo,
} from '@onekeyhq/shared/types/tx';
import {
  EDecodedTxActionType,
  EDecodedTxDirection,
  EDecodedTxStatus,
  EReplaceTxType,
} from '@onekeyhq/shared/types/tx';

import { getHistoryTxMeta } from '../../utils';

import {
  HistoryAddressInfo,
  HistoryDetailsLayout,
} from './components/HistoryDetailsLayout';
import { useStarknetPrivateHistoryTx } from './components/StarknetTxMeta';
import { getTronResourceUsage } from './components/TronTxMeta';
import {
  InfoItem,
  InfoItemGroup,
  XmrTxKeyInfoItem,
  useXmrSentTxKeys,
} from './components/TxDetailsInfoItem';
import { TxKYTRiskCheck } from './components/TxKYTRiskCheck';
import { getTxConfirmSubtitle } from './txConfirmSubtitle';

import type {
  IHistoryDetailsEndpoint,
  IHistoryDetailsHero,
  IHistoryDetailsHeroRow,
  IHistoryDetailsTxKey,
} from './components/HistoryDetailsLayout';
import type { RouteProp } from '@react-navigation/core';
import type { ColorValue } from 'react-native';

// The chains with rows of their own (`getHistoryTxMeta`) whose rows the new history layout carries.
const NEW_LAYOUT_CHAIN_ROW_IMPLS = new Set<string>([
  IMPL_TRON,
  IMPL_XRP,
  IMPL_COSMOS,
  IMPL_TON,
  IMPL_STELLAR,
  IMPL_ALGO,
  IMPL_ADA,
  IMPL_DNX,
  IMPL_LIGHTNING,
  IMPL_LIGHTNING_TESTNET,
  IMPL_STARKNET,
]);

function getTxStatusTextProps(
  status: EDecodedTxStatus | EOnChainHistoryTxStatus | undefined,
): {
  key: ETranslations;
  color: ColorValue;
  // True only for an explicitly-broadcast Pending tx; gates the spinner and ETA
  // subtitle. The unknown/not-yet-loaded fallback below shows the "confirming"
  // copy but leaves this false (no live tx to estimate yet).
  isConfirming: boolean;
} {
  if (
    status === EDecodedTxStatus.Pending ||
    status === EOnChainHistoryTxStatus.Pending
  ) {
    // A broadcast on-chain tx is "confirming", not "pending" (OK-56372).
    return {
      key: ETranslations.global_confirming,
      color: '$textCaution',
      isConfirming: true,
    };
  }

  if (
    status === EDecodedTxStatus.Confirmed ||
    status === EOnChainHistoryTxStatus.Success
  ) {
    return {
      key: ETranslations.global_success,
      color: '$textSuccess',
      isConfirming: false,
    };
  }

  if (
    status === EDecodedTxStatus.Dropped ||
    status === EDecodedTxStatus.Removed ||
    status === EDecodedTxStatus.Failed ||
    status === EOnChainHistoryTxStatus.Failed
  ) {
    return {
      key: ETranslations.global_failed,
      color: '$textCritical',
      isConfirming: false,
    };
  }

  // Unknown / not-yet-loaded status is treated as confirming (OK-56372).
  return {
    key: ETranslations.global_confirming,
    color: '$textCaution',
    isConfirming: false,
  };
}

// Compact action button used in the confirming-state status row (OK-56372 §6).
// Button locks the font size to its `size` variant with no override prop, so we
// render custom text via `childrenAsText={false}` to get `$bodySmMedium`.
function CompactReplaceButton({
  variant = 'secondary',
  children,
  testID,
  onPress,
}: {
  variant?: 'primary' | 'secondary';
  children: string;
  testID?: string;
  onPress?: () => void;
}) {
  return (
    <Button
      testID={testID}
      size="small"
      variant={variant}
      childrenAsText={false}
      px="$3"
      onPress={onPress}
    >
      <SizableText
        size="$bodySmMedium"
        color={variant === 'primary' ? '$textInverse' : '$text'}
      >
        {children}
      </SizableText>
    </Button>
  );
}

export function AssetItem({
  asset,
  index,
  direction,
  amount,
  networkIcon,
  currencySymbol,
  isApprove,
  isApproveUnlimited,
  isAllNetworks,
  networkId,
}: {
  asset: {
    name: string;
    symbol: string;
    icon: string;
    isNFT?: boolean;
    isNative?: boolean;
    price?: string;
  };
  index: number;
  direction?: EDecodedTxDirection;
  amount: string;
  networkIcon: string;
  currencySymbol: string;
  isApprove?: boolean;
  isApproveUnlimited?: boolean;
  isAllNetworks?: boolean;
  networkId?: string;
}) {
  const intl = useIntl();
  let primary = null;
  let secondary = null;

  const amountAbs = new BigNumber(amount).abs().toFixed();

  if (isApprove) {
    if (new BigNumber(amountAbs).eq(0)) {
      primary = (
        <SizableText
          textAlign="right"
          size="$bodyLgMedium"
          color="$textSuccess"
        >
          {intl.formatMessage(
            { id: ETranslations.global_revoke_approve },
            {
              symbol: asset.symbol,
            },
          )}
        </SizableText>
      );
    } else {
      primary = (
        <NumberSizeableTextWrapper
          hideValue
          textAlign="right"
          size="$bodyLgMedium"
          color="$textSuccess"
          formatter="value"
        >
          {isApproveUnlimited
            ? intl.formatMessage({
                id: ETranslations.swap_page_button_approve_unlimited,
              })
            : intl.formatMessage(
                { id: ETranslations.form__approve_str },
                {
                  amount: amountAbs,
                  symbol: asset.symbol,
                },
              )}
        </NumberSizeableTextWrapper>
      );
    }
  } else if (!amount) {
    primary = (
      <NumberSizeableTextWrapper
        hideValue
        formatter="value"
        textAlign="right"
        size="$bodyLgMedium"
        color="$text"
      >
        -
      </NumberSizeableTextWrapper>
    );
    secondary = primary;
  } else {
    primary = (
      <NumberSizeableTextWrapper
        hideValue
        numberOfLines={1}
        textAlign="right"
        size="$bodyLgMedium"
        color={direction === EDecodedTxDirection.IN ? '$textSuccess' : '$text'}
        formatter="balance"
        formatterOptions={{
          tokenSymbol: asset.isNFT ? '' : asset.symbol,
          showPlusMinusSigns: true,
        }}
      >
        {`${direction === EDecodedTxDirection.IN ? '+' : '-'}${amountAbs}`}
      </NumberSizeableTextWrapper>
    );
    secondary = !isNil(asset.price) ? (
      <NumberSizeableTextWrapper
        hideValue
        textAlign="right"
        size="$bodyMd"
        color="$textSubdued"
        formatter="value"
        formatterOptions={{ currency: currencySymbol }}
      >
        {new BigNumber(amountAbs).times(asset.price ?? 0).toFixed()}
      </NumberSizeableTextWrapper>
    ) : null;
  }

  return (
    <ListItem key={index}>
      <Token
        isNFT={asset.isNFT}
        tokenImageUri={asset.icon}
        symbol={asset.symbol}
        networkImageUri={isAllNetworks ? networkIcon : undefined}
        showNetworkIcon={isAllNetworks}
        networkId={networkId}
      />
      <ListItem.Text
        flexGrow={1}
        flexBasis={0}
        minWidth={96}
        primary={asset.isNFT ? asset.name : asset.symbol}
        primaryTextProps={{
          numberOfLines: 1,
        }}
        secondary={asset.name}
      />
      <ListItem.Text
        flexShrink={1}
        primary={primary}
        secondary={secondary}
        align="right"
      />
    </ListItem>
  );
}

function NotificationAccountInfo({
  notificationAccountId,
  networkId,
  allowClickAccountNameSwitch,
  addressMap,
}: {
  notificationAccountId: string;
  networkId: string;
  allowClickAccountNameSwitch: boolean | undefined;
  addressMap?: Record<string, IAddressInfo>;
}) {
  const { account: notificationAccount } = useAccountData({
    networkId,
    accountId: notificationAccountId,
  });
  const notificationAccountAddress = useMemo(
    () =>
      notificationAccount?.addressDetail?.normalizedAddress ||
      notificationAccount?.address,
    [notificationAccount],
  );
  const intl = useIntl();

  // account may be deleted
  if (!notificationAccountAddress) {
    return null;
  }

  return (
    <>
      <Divider mx="$5" />
      <InfoItemGroup>
        <InfoItem
          label={intl.formatMessage({ id: ETranslations.global_account })}
          renderContent={notificationAccountAddress}
          compact
          description={
            notificationAccountAddress ? (
              <AddressInfo
                address={notificationAccountAddress}
                accountId={notificationAccount?.id}
                networkId={networkId}
                allowClickAccountNameSwitch={allowClickAccountNameSwitch}
                addressMap={addressMap}
              />
            ) : null
          }
        />
      </InfoItemGroup>
    </>
  );
}

function HistoryDetails() {
  const intl = useIntl();
  const route =
    useRoute<
      RouteProp<
        IModalAssetDetailsParamList,
        EModalAssetDetailRoutes.HistoryDetails
      >
    >();

  const {
    accountId,
    networkId,
    transactionHash,
    notificationId,
    notificationAccountId,
    allowClickAccountNameSwitch,
    historyTx: routeHistoryTx,
    privacyChainPoolId,
    isAllNetworks,
    checkIsFocused = true,
  } = route.params;

  const initializedCurrency = useRef<string | undefined>(undefined);
  const historyConfirmed = useRef(false);
  const privateSendSwapDetailOpened = useRef(false);

  const navigation = useAppNavigation();
  const [settings] = useSettingsPersistAtom();
  const [{ currencyMap }] = useCurrencyPersistAtom();
  const requestCurrency = settings.currencyInfo.id;

  const { account, network, vaultSettings } = useAccountData({
    networkId,
    accountId,
  });

  const isLocalWalletHistory = !!vaultSettings?.localWallet;
  const refreshTransfer =
    !isLocalWalletHistory && hasIndexedTokenTransfers(routeHistoryTx);
  const historyTxParam = useMemo(
    () =>
      routeHistoryTx &&
      (refreshTransfer ||
        routeHistoryTx.fiatCurrency ||
        routeHistoryTx.feeFiatCurrency)
        ? convertHistoryTxFiatCurrency({
            tx: routeHistoryTx,
            targetCurrency: requestCurrency,
            currencyMap,
            hideUnconvertible: true,
          })
        : routeHistoryTx,
    [routeHistoryTx, refreshTransfer, requestCurrency, currencyMap],
  );
  useEffect(() => {
    if (!isLocalWalletHistory) return;
    // Detail snapshots can contain decrypted memos and private recipients,
    // including one that landed before vault settings resolved.
    // Keep these facts in wallet-owned storage, not the shared display cache.
    swrCacheUtils.removeByPrefix(
      `${swrCacheNamespaces.historyTxDetail}:v1:${networkId}:`,
    );
    swrCacheUtils.flushNow();
  }, [isLocalWalletHistory, networkId]);
  const accountAddress = route.params?.accountAddress || account?.address;
  const txid = transactionHash || historyTxParam?.decodedTx.txid || '';
  const xmrTxKeys = useXmrSentTxKeys({
    enabled:
      network?.impl === IMPL_XMR ||
      networkUtils.getNetworkImpl({ networkId }) === IMPL_XMR,
    networkId,
    accountId,
    txid,
  });
  const newLayoutXmrTxKey = useMemo<IHistoryDetailsTxKey | undefined>(() => {
    if (xmrTxKeys.status === 'available' && xmrTxKeys.txKey) {
      return { status: 'available', value: xmrTxKeys.txKey };
    }
    if (xmrTxKeys.status === 'requiresDevice') {
      return {
        status: 'requiresDevice',
        isRevealing: xmrTxKeys.isRevealing,
        onReveal: () => {
          void xmrTxKeys.reveal();
        },
      };
    }
    return undefined;
  }, [xmrTxKeys]);
  const isInitialPrivateSendHistory = historyTxParam
    ? isPrivateSendHistoryTx(historyTxParam)
    : false;

  useEffect(() => {
    privateSendSwapDetailOpened.current = false;
  }, [isInitialPrivateSendHistory, txid]);

  const openPrivateSendHistoryDetailOnce = useCallback(
    async (historyTx: IAccountHistoryTx) => {
      if (!isPrivateSendHistoryTx(historyTx)) {
        return false;
      }
      if (privateSendSwapDetailOpened.current) {
        return true;
      }
      privateSendSwapDetailOpened.current = true;
      return maybeOpenPrivateSendHistoryDetail({
        historyTx,
        navigation,
        accountAddress,
        network,
        currencySymbol: settings.currencyInfo.symbol,
      });
    },
    [accountAddress, navigation, network, settings.currencyInfo.symbol],
  );

  const { result, isLoading } = usePromiseResult(
    async () => {
      if (isInitialPrivateSendHistory && historyTxParam) {
        initializedCurrency.current = requestCurrency;
        await openPrivateSendHistoryDetailOnce(historyTxParam);
        return {
          txDetails: undefined,
          decodedOnChainTx: historyTxParam,
          addressMap: undefined,
        };
      }

      if (!accountAddress) return;
      const r = await backgroundApiProxy.serviceHistory.fetchHistoryTxDetails({
        accountId,
        networkId,
        accountAddress,
        txid,
        privacyChainPoolId,
        requestCurrency,
        fixConfirmedTxStatus: vaultSettings?.fixConfirmedTxEnabled,
        // narrow vault extra params (btc find-address) to the addresses the
        // tapped tx involves; deep links have no tx context and fall back
        // to the vault's full claimed set
        txInvolvedAddresses: historyTxParam
          ? collectDecodedTxInvolvedAddresses({
              decodedTx: historyTxParam.decodedTx,
            })
          : undefined,
      });
      initializedCurrency.current = requestCurrency;
      if (
        r?.data &&
        r?.data.status !== EOnChainHistoryTxStatus.Pending &&
        historyTxParam?.decodedTx.status === EDecodedTxStatus.Pending
      ) {
        historyConfirmed.current = true;
        appEventBus.emit(EAppEventBusNames.HistoryTxStatusChanged, undefined);
      }

      let decodedOnChainTx: IAccountHistoryTx | undefined = historyTxParam;

      if ((!decodedOnChainTx && r?.data) || refreshTransfer) {
        decodedOnChainTx =
          await backgroundApiProxy.serviceHistory.decodeOnChainHistoryTx({
            accountId,
            networkId,
            accountAddress,
            tx: r?.data,
            cachedTx: historyTxParam,
            requestCurrency,
            tokens: r?.tokens,
            nfts: r?.nfts,
          });
      }

      if (decodedOnChainTx && isPrivateSendHistoryTx(decodedOnChainTx)) {
        await openPrivateSendHistoryDetailOnce(decodedOnChainTx);
        return {
          txDetails: undefined,
          decodedOnChainTx,
          addressMap: undefined,
        };
      }

      return {
        txDetails: r?.data,
        decodedOnChainTx,
        addressMap: r?.addressMap,
      };
    },

    [
      accountAddress,
      accountId,
      networkId,
      txid,
      privacyChainPoolId,
      vaultSettings?.fixConfirmedTxEnabled,
      requestCurrency,
      historyTxParam,
      isInitialPrivateSendHistory,
      refreshTransfer,
      openPrivateSendHistoryDetailOnce,
    ],
    {
      debounced: POLLING_DEBOUNCE_INTERVAL,
      watchLoading: true,
      alwaysSetState: true,
      pollingInterval: POLLING_INTERVAL_FOR_HISTORY,
      checkIsFocused,
      // Seed the last-known detail synchronously on re-open so the confirming
      // subtitle (ETA) renders immediately instead of flashing the "waiting"
      // fallback before the request resolves (OK-56372).
      swrKey: txid
        ? swrKeys.historyTxDetail({
            networkId,
            accountAddress,
            txid,
            currency: requestCurrency,
          })
        : undefined,
      swrShouldPersist: () =>
        !isLocalWalletHistory &&
        !readStarknetPrivacyBlock(historyTxParam?.decodedTx.extraInfo),
      overrideIsFocused: (isPageFocused) =>
        isPageFocused &&
        !privateSendSwapDetailOpened.current &&
        (initializedCurrency.current !== requestCurrency ||
          ((historyTxParam?.decodedTx.status ?? EDecodedTxStatus.Pending) ===
            EDecodedTxStatus.Pending &&
            !historyConfirmed.current)),
    },
  );

  const { txDetails, decodedOnChainTx, addressMap } = result || {};
  const loadedHistoryTx = refreshTransfer
    ? (decodedOnChainTx ?? historyTxParam)
    : (historyTxParam ?? decodedOnChainTx);
  const [devSettings] = useDevSettingsPersistAtom();
  // A Starknet private transfer on the new page: what the wallet reads of it with the account's keys stands in for the
  // actions the chain doesn't show, so its amount leads and its other side is a row (today's page lists them in a block
  // of their own).
  const starknetPrivateTx = useStarknetPrivateHistoryTx({
    decodedTx: loadedHistoryTx?.decodedTx,
    enabled: getDevSettingsNewConfirmLayout(devSettings),
  });
  const historyTx = useMemo(() => {
    const readActions = starknetPrivateTx.tx?.decodedTx.actions;
    if (!loadedHistoryTx || !readActions?.length) {
      return loadedHistoryTx;
    }
    return {
      ...loadedHistoryTx,
      decodedTx: { ...loadedHistoryTx.decodedTx, actions: readActions },
    };
  }, [loadedHistoryTx, starknetPrivateTx.tx]);

  // Prefer the detail response's KYT block, falling back to the one carried from
  // the history list so the section renders before the detail request resolves.
  const kytResult = useMemo(
    () => txDetails?.kyt ?? historyTx?.decodedTx.kyt,
    [txDetails?.kyt, historyTx?.decodedTx.kyt],
  );
  const kytReceives = useMemo(
    () =>
      historyTx?.decodedTx.actions?.flatMap(
        (action) => action.assetTransfer?.receives ?? [],
      ) ?? [],
    [historyTx?.decodedTx.actions],
  );

  useEffect(() => {
    if (txDetails && notificationId) {
      void backgroundApiProxy.serviceNotification.ackNotificationMessage({
        msgId: notificationId,
        action: ENotificationPushMessageAckAction.readed,
      });
    }
  }, [txDetails, notificationId]);

  const handleReplaceTxSuccess = useCallback(() => {
    navigation.popStack();
  }, [navigation]);

  const {
    handleReplaceTx,
    handleCheckSpeedUpState,
    canReplaceTx,
    canCancelTx,
    cancelTxEnabled,
    speedUpCancelEnabled,
    checkSpeedUpStateEnabled,
  } = useReplaceTx({
    historyTx,
    onSuccess: handleReplaceTxSuccess,
    isConfirmed:
      txDetails && txDetails.status !== EOnChainHistoryTxStatus.Pending,
  });

  const handleViewUTXOsOnPress = useCallback(() => {
    navigation.push(EModalAssetDetailRoutes.UTXODetails, {
      accountId,
      networkId,
      txId: txid,
      privacyChainPoolId,
      inputs: isLocalWalletHistory
        ? undefined
        : historyTx?.decodedTx.actions[0]?.assetTransfer?.utxoFrom,
      outputs: isLocalWalletHistory
        ? undefined
        : historyTx?.decodedTx.actions[0]?.assetTransfer?.utxoTo,
    });
  }, [
    navigation,
    accountId,
    networkId,
    txid,
    historyTx?.decodedTx.actions,
    privacyChainPoolId,
    isLocalWalletHistory,
  ]);

  const txAddresses = useMemo(() => {
    if (!historyTx) {
      return undefined;
    }
    const { decodedTx } = historyTx;
    const sends = historyTx.decodedTx.actions[0]?.assetTransfer?.sends ?? [];
    const receives =
      historyTx.decodedTx.actions[0]?.assetTransfer?.receives ?? [];

    if (vaultSettings?.isUtxo) {
      // count external parties only: a UTXO account spans many addresses
      // (rotated receive/change addresses, claimed find-address entries).
      // When the server's isOwn flag is present, trust it exclusively;
      // when it is missing (locally built txs before server backfill),
      // fall back to the display address comparison instead of treating
      // undefined as external
      const utxoSends = sends.filter((send) =>
        isNil(send.isOwn) ? send.from !== accountAddress : !send.isOwn,
      );
      const utxoReceives = receives.filter((receive) =>
        isNil(receive.isOwn) ? receive.to !== accountAddress : !receive.isOwn,
      );

      const from =
        utxoSends.length > 1
          ? intl.formatMessage(
              { id: ETranslations.explore_addresses_count },
              { 'number': utxoSends.length },
            )
          : (utxoSends[0]?.from ?? sends[0]?.from ?? decodedTx.signer);

      const to =
        utxoReceives.length > 1
          ? intl.formatMessage(
              { id: ETranslations.explore_addresses_count },
              { 'number': utxoReceives.length },
            )
          : (utxoReceives[0]?.to ??
            receives[0]?.to ??
            decodedTx.to ??
            decodedTx.actions[0]?.assetTransfer?.to);
      return {
        from,
        to,
        isSingleTransfer:
          from === to
            ? true
            : new BigNumber(utxoSends.length ?? 0)
                .plus(utxoReceives.length ?? 0)
                .isLessThanOrEqualTo(1),
      };
    }

    const from = decodedTx.signer;
    let to = decodedTx.actions[0]?.assetTransfer?.to ?? decodedTx.to;
    if (vaultSettings?.impl === IMPL_DOT && !to) {
      to = txDetails?.to;
    }
    // Solana: For Receive type transactions, get the actual receiving address from receives array
    if (
      vaultSettings?.impl === IMPL_SOL &&
      isEmpty(sends) &&
      !isEmpty(receives)
    ) {
      to = receives[0]?.to ?? to;
    }

    return {
      from,
      to,
      isSingleFrom: [...sends, ...receives].every((e) => e.from === from),
      isSingleTo: [...sends, ...receives].every((e) => e.to === to),
      isSingleTransfer:
        from === to
          ? true
          : new BigNumber(sends?.length ?? 0).plus(receives?.length ?? 0).eq(1),
    };
  }, [
    accountAddress,
    historyTx,
    intl,
    txDetails?.to,
    vaultSettings?.impl,
    vaultSettings?.isUtxo,
  ]);

  const renderAssetsChange = useCallback(
    ({
      transfers,
      approve,
      direction,
    }: {
      transfers: IDecodedTxTransferInfo[] | undefined;
      approve: IDecodedTxActionTokenApprove | undefined;
      direction: EDecodedTxDirection | undefined;
    }) => {
      if (approve) {
        const asset = {
          name: approve.name,
          symbol: approve.symbol,
          icon: approve.icon ?? '',
        };

        return (
          <AssetItem
            index={0}
            asset={asset}
            direction={direction}
            isApprove
            isApproveUnlimited={approve.isInfiniteAmount}
            amount={approve.amount}
            networkIcon={network?.logoURI ?? ''}
            currencySymbol={settings.currencyInfo.symbol}
            isAllNetworks={isAllNetworks}
            networkId={networkId}
          />
        );
      }

      return transfers?.map((transfer, index) => {
        const asset = {
          name: transfer.name,
          symbol: transfer.symbol,
          icon: transfer.icon,
          isNFT: transfer.isNFT,
          isNative: transfer.isNative,
          price: transfer.price,
        };

        return (
          <AssetItem
            key={index}
            index={index}
            asset={asset}
            direction={direction}
            amount={transfer.amount}
            networkIcon={network?.logoURI ?? ''}
            currencySymbol={settings.currencyInfo.symbol}
            isAllNetworks={isAllNetworks}
            networkId={networkId}
          />
        );
      });
    },
    [isAllNetworks, network?.logoURI, networkId, settings.currencyInfo.symbol],
  );

  const isSendToSelf = useMemo(
    () =>
      !!(
        txAddresses &&
        txAddresses.isSingleTransfer &&
        txAddresses.from &&
        txAddresses.to &&
        txAddresses.from === txAddresses.to &&
        !isEmpty(historyTx?.decodedTx.actions[0]?.assetTransfer?.sends) &&
        historyTx?.decodedTx.actions[0]?.assetTransfer?.sends[0]
          ?.tokenIdOnNetwork ===
          historyTx?.decodedTx.actions[0]?.assetTransfer?.receives[0]
            ?.tokenIdOnNetwork
      ),
    [historyTx?.decodedTx.actions, txAddresses],
  );

  const historyDetailsTitle = useMemo(() => {
    if (!historyTx) {
      return '';
    }
    const { decodedTx } = historyTx;
    const action = decodedTx.actions[0];
    const sends = action?.assetTransfer?.sends;
    const receives = action?.assetTransfer?.receives;
    const operation = getStarknetHistoryOperationTitle(decodedTx.extraInfo, {
      isReceive: isEmpty(sends) && !isEmpty(receives),
    });
    if (operation) {
      return formatMockMessage(intl, operation);
    }
    const { label, type } = decodedTx.payload ?? {};
    let title: string | undefined;

    if (isSendToSelf) {
      title = intl.formatMessage({ id: ETranslations.global_send });
    } else if (!isEmpty(sends) && isEmpty(receives)) {
      title = intl.formatMessage({ id: ETranslations.global_send });
    } else if (isEmpty(sends) && !isEmpty(receives)) {
      title = intl.formatMessage({ id: ETranslations.global_receive });
    } else if (type === EOnChainHistoryTxType.Send) {
      title = intl.formatMessage({ id: ETranslations.global_send });
    } else if (type === EOnChainHistoryTxType.Receive) {
      title = intl.formatMessage({ id: ETranslations.global_receive });
    }

    // Only let the indexer label win when it actually has one: networks the
    // indexer cannot parse return an empty label, and overwriting with it
    // wiped out the title derived above.
    if (
      !isLocalWalletHistory &&
      label &&
      (!historyTx.isLocalCreated ||
        decodedTx.status !== EDecodedTxStatus.Pending)
    ) {
      title =
        formatIndexedHistoryTitle({
          history: historyTx,
          action,
          intl,
          directionTitle: title,
        }) ?? label;
    }
    title ??= label;

    // Same fallbacks the history list item uses, so the row and its details
    // page never disagree on the action type.
    if (!title && action?.assetTransfer?.isInternalSwap) {
      title = intl.formatMessage({
        id: ETranslations.global_swap,
      });
    } else if (!title && action?.assetTransfer?.isInternalStaking) {
      title =
        action.assetTransfer.internalStakingLabel ||
        (historyTx.stakingInfo
          ? getStakingActionLabel({ stakingInfo: historyTx.stakingInfo })
          : '');
    }

    if (!title && (action?.functionCall || action?.unknownAction)) {
      title =
        action.functionCall?.functionName ||
        action.unknownAction?.label ||
        intl.formatMessage({
          id: ETranslations.transaction__contract_interaction,
        });
    }

    return title;
  }, [historyTx, intl, isSendToSelf, isLocalWalletHistory]);

  const transfersToRender = useMemo(() => {
    if (!historyTx) {
      return undefined;
    }
    let transfers: {
      transfers?: IDecodedTxTransferInfo[];
      approve?: IDecodedTxActionTokenApprove;
      direction?: EDecodedTxDirection;
    }[] = [];

    const { decodedTx } = historyTx;

    let sends = decodedTx.actions[0]?.assetTransfer?.sends;
    let receives = decodedTx.actions[0]?.assetTransfer?.receives;
    if (vaultSettings?.impl === IMPL_DOT) {
      sends = decodedTx.actions[0]?.assetTransfer?.sends.map((e, i) => ({
        ...e,
        ...txDetails?.sends?.[i],
      }));
      receives = decodedTx.actions[0]?.assetTransfer?.receives.map((e, i) => ({
        ...e,
        ...txDetails?.receives?.[i],
      }));
    }

    const onChainTxPayload = historyTx.decodedTx.payload;

    if (vaultSettings?.isUtxo) {
      sends = sends?.filter((send) => (isNil(send.isOwn) ? true : send.isOwn));
      receives = receives?.filter((receive) =>
        isNil(receive.isOwn) ? true : receive.isOwn,
      );
    }

    if (
      isSendToSelf &&
      onChainTxPayload &&
      sends &&
      !isEmpty(sends) &&
      !vaultSettings?.isUtxo
    ) {
      receives = [];
    } else if (vaultSettings?.isUtxo && onChainTxPayload) {
      if (
        onChainTxPayload.type === EOnChainHistoryTxType.Send &&
        sends &&
        !isEmpty(sends)
      ) {
        sends = [
          {
            ...sends[0],
            from: decodedTx.signer,
            to: decodedTx.to ?? decodedTx.actions[0]?.assetTransfer?.to ?? '',
            amount: onChainTxPayload.value,
          },
        ];
        receives = [];
      } else if (
        onChainTxPayload.type === EOnChainHistoryTxType.Receive &&
        receives &&
        !isEmpty(receives)
      ) {
        receives = [
          {
            ...receives[0],
            from: decodedTx.signer,
            to: decodedTx.to ?? decodedTx.actions[0]?.assetTransfer?.to ?? '',
            amount: onChainTxPayload.value,
          },
        ];
        sends = [];
      }
    }

    const approve = historyTx.decodedTx.actions[0]?.tokenApprove;
    transfers = [
      {
        transfers: sends,
        direction: EDecodedTxDirection.OUT,
      },
      {
        transfers: receives,
        direction: EDecodedTxDirection.IN,
      },
      {
        approve,
      },
    ];

    return transfers.filter(Boolean);
  }, [
    historyTx,
    isSendToSelf,
    txDetails?.receives,
    txDetails?.sends,
    vaultSettings?.impl,
    vaultSettings?.isUtxo,
  ]);

  // Cap the asset-change rows for the whole tx (sends + receives combined) so a
  // tx that moves many assets at once (e.g. thousands of NFTs) renders at most
  // MAX_DISPLAYED_TRANSFERS rows plus a single "+N" overflow row instead of
  // mounting every transfer (which would freeze the page — see OK-55756). The
  // full list remains available via the block explorer. `approve` rows are a
  // separate, small action and are not counted toward the cap.
  const cappedAssetChange = useMemo(() => {
    if (!transfersToRender) {
      return undefined;
    }
    const transferRows: {
      transfer: IDecodedTxTransferInfo;
      direction?: EDecodedTxDirection;
    }[] = [];
    const approves: IDecodedTxActionTokenApprove[] = [];
    transfersToRender.forEach((block) => {
      if (block.approve) {
        approves.push(block.approve);
      } else if (block.transfers) {
        block.transfers.forEach((transfer) =>
          transferRows.push({ transfer, direction: block.direction }),
        );
      }
    });
    // Only collapse into a "+N" row when it hides 2+ transfers — show a single
    // trailing transfer instead. Keeps overflowCount >= 2 so the plural-only
    // "+N assets" label stays grammatically correct (never "+1 assets").
    const visibleCount =
      transferRows.length > MAX_DISPLAYED_TRANSFERS + 1
        ? MAX_DISPLAYED_TRANSFERS
        : transferRows.length;
    const overflowRows = transferRows.slice(visibleCount);
    return {
      visibleRows: transferRows.slice(0, visibleCount),
      overflowCount: overflowRows.length,
      // Match the overflow chip's corner to what it summarizes: NFT images use
      // a rounded square ($2), fungible tokens use a circle ($full).
      overflowIsNFT:
        overflowRows.length > 0 &&
        overflowRows.every(({ transfer }) => transfer.isNFT),
      approves,
    };
  }, [transfersToRender]);

  const renderReplaceTxActions = useCallback(() => {
    if (!canReplaceTx && !checkSpeedUpStateEnabled) return null;

    const renderCancelActions = () => (
      <XStack gap="$2">
        <SpeedUpAction
          compact
          networkId={networkId}
          onSpeedUp={() =>
            handleReplaceTx({ replaceType: EReplaceTxType.SpeedUp })
          }
        />
        {cancelTxEnabled ? (
          <CompactReplaceButton
            testID="asset-details-render-cancel-actions-btn"
            onPress={() =>
              handleReplaceTx({ replaceType: EReplaceTxType.Cancel })
            }
          >
            {intl.formatMessage({ id: ETranslations.global_cancel })}
          </CompactReplaceButton>
        ) : null}
      </XStack>
    );

    const renderSpeedUpCancelAction = () => (
      <>
        {speedUpCancelEnabled ? (
          <CompactReplaceButton
            testID="asset-details-render-speed-up-cancel-action-btn"
            variant="primary"
            onPress={() =>
              handleReplaceTx({ replaceType: EReplaceTxType.SpeedUp })
            }
          >
            {intl.formatMessage({
              id: ETranslations.speed_up_cancellation,
            })}
          </CompactReplaceButton>
        ) : null}
      </>
    );

    const renderCheckSpeedUpState = () => (
      <CompactReplaceButton
        testID="asset-details-render-check-speed-up-state-btn"
        variant="primary"
        onPress={() => handleCheckSpeedUpState()}
      >
        {intl.formatMessage({
          id: ETranslations.tx_accelerate_order_inquiry_label,
        })}
      </CompactReplaceButton>
    );

    const renderReplaceButtons = () => {
      if (!canReplaceTx) return null;
      return canCancelTx ? renderCancelActions() : renderSpeedUpCancelAction();
    };

    return (
      <XStack ml="$2">
        {renderReplaceButtons()}
        {checkSpeedUpStateEnabled ? renderCheckSpeedUpState() : null}
      </XStack>
    );
  }, [
    canCancelTx,
    canReplaceTx,
    cancelTxEnabled,
    speedUpCancelEnabled,
    checkSpeedUpStateEnabled,
    handleReplaceTx,
    handleCheckSpeedUpState,
    networkId,
    intl,
  ]);

  // The tx's status as both layouts show it; read at render time, so the confirming subtitle follows the clock.
  const resolveTxStatus = useCallback(() => {
    let status = txDetails?.status ?? historyTx?.decodedTx.status;
    // The detail API answers Pending for a hash it does not know. A drop the
    // wallet verified outranks that placeholder: a local wallet's own record,
    // or one the vault checked against the chain (isFinal). A replaced tx is
    // dropped without that check and keeps the answer of the API.
    if (
      (isLocalWalletHistory || historyTx?.decodedTx.isFinal) &&
      status === EOnChainHistoryTxStatus.Pending &&
      historyTx?.decodedTx.status === EDecodedTxStatus.Dropped
    )
      status = EDecodedTxStatus.Dropped;
    const { key, color, isConfirming } = getTxStatusTextProps(status);

    const broadcastTimeMs = txDetails?.timestamp
      ? txDetails.timestamp * 1000
      : (historyTx?.decodedTx.updatedAt ?? historyTx?.decodedTx.createdAt);
    const subtitle = isConfirming
      ? getTxConfirmSubtitle({
          confirmationETASeconds: txDetails?.confirmationETASeconds,
          confirmationETABlocks: txDetails?.confirmationETABlocks,
          broadcastTimeMs,
          nowMs: Date.now(),
          // Mirror only the real speed-up entry (renderReplaceButtons requires
          // canReplaceTx); the "Order inquiry" button is not an accelerate
          // action, so checkSpeedUpStateEnabled must not unlock the nudge.
          // Stays undefined until the async capability check resolves.
          canSpeedUp: canReplaceTx,
        })
      : null;
    let badgeId: ETranslations | undefined;
    if (
      historyTx?.replacedType &&
      txDetails?.status === EOnChainHistoryTxStatus.Pending
    ) {
      badgeId =
        historyTx.replacedType === EReplaceTxType.SpeedUp
          ? ETranslations.global_sped_up
          : ETranslations.global_cancelling;
    }
    return { key, color, isConfirming, subtitle, badgeId };
  }, [
    isLocalWalletHistory,
    historyTx?.decodedTx.isFinal,
    historyTx?.decodedTx.status,
    historyTx?.decodedTx.updatedAt,
    historyTx?.decodedTx.createdAt,
    txDetails?.status,
    txDetails?.timestamp,
    txDetails?.confirmationETASeconds,
    txDetails?.confirmationETABlocks,
    historyTx?.replacedType,
    canReplaceTx,
  ]);

  const renderTxStatus = useCallback(() => {
    const { key, color, isConfirming, subtitle, badgeId } = resolveTxStatus();
    return (
      <YStack gap="$1">
        <XStack minHeight="$5" alignItems="center">
          {isConfirming ? <Spinner size="small" mr="$2" /> : null}
          <SizableText size="$bodyMdMedium" color={color}>
            {intl.formatMessage({ id: key })}
          </SizableText>
          {badgeId ? (
            <Badge badgeSize="sm" badgeType="info" ml="$2">
              {intl.formatMessage({ id: badgeId })}
            </Badge>
          ) : null}
          {renderReplaceTxActions()}
        </XStack>
        {subtitle ? (
          <SizableText size="$bodySm" color="$textSubdued">
            {intl.formatMessage({ id: subtitle.id }, subtitle.values)}
          </SizableText>
        ) : null}
      </YStack>
    );
  }, [intl, renderReplaceTxActions, resolveTxStatus]);

  const localWalletHistoryFlow = useMemo(
    () =>
      isLocalWalletHistory
        ? getPrivacyChainPublicDisplayFlow({
            publicAddressPattern:
              vaultSettings?.localWallet?.publicAddressPattern,
            transfer: historyTx?.decodedTx.actions[0]?.assetTransfer,
          })
        : undefined,
    [
      historyTx?.decodedTx.actions,
      isLocalWalletHistory,
      vaultSettings?.localWallet?.publicAddressPattern,
    ],
  );
  const isSentFromThisWallet =
    (!!historyTx?.decodedTx.signer &&
      historyTx.decodedTx.signer === historyTx.decodedTx.owner) ||
    (isLocalWalletHistory && !!txDetails?.sends?.some((send) => send.isOwn));
  // Every endpoint a local-wallet row shows, in order: shielded and private
  // ones, then public addresses. The background leaves an own address only
  // when it is a displayed one; anything else is named by its pool.
  const localWalletEndpoints = useMemo(() => {
    if (!isLocalWalletHistory || !vaultSettings?.localWallet) return undefined;
    const localWallet = toPrivacyChainLocalWalletDisplay(
      vaultSettings.localWallet,
    );
    const transfer = historyTx?.decodedTx.actions[0]?.assetTransfer;
    const ownAddresses = collectPrivacyChainOwnAddresses({
      owner: historyTx?.decodedTx.owner,
      transfer,
      inputTransfers: txDetails?.sends,
      outputTransfers: txDetails?.receives,
    });
    const flow = getPrivacyChainEndpointFlow({
      pools: localWallet.pools,
      publicAddressPattern: localWallet.publicAddressPattern,
      privateAddressPattern: localWallet.privateAddressPattern,
      transfer,
      inputTransfers: txDetails?.sends,
      outputTransfers: txDetails?.receives,
      isSent: isSentFromThisWallet,
      ownAddresses,
    });
    const publicPoolId = localWallet.pools?.find(
      (pool) => pool.kind === 'public',
    )?.id;
    const resolve = (direction: 'from' | 'to') => {
      const items: { item: IPrivacyChainEndpointItem; isPublic: boolean }[] = [
        ...flow[direction].map((item) => ({ item, isPublic: false })),
        ...(localWalletHistoryFlow?.[direction] ?? []).map((address) => ({
          item: ownAddresses.has(address)
            ? ({
                kind: 'own',
                poolId: publicPoolId,
                address,
              } as const)
            : ({ kind: 'address', address } as const),
          isPublic: true,
        })),
      ];
      const resolved = items.map(({ item, isPublic }) => ({
        ...resolvePrivacyChainEndpointDisplay({
          intl,
          localWallet,
          item,
        }),
        poolId: item.kind === 'address' ? undefined : item.poolId,
        isPublic,
      }));
      // A shown own address makes the same pool's fallback name redundant.
      const poolsWithOwnAddress = new Set(
        resolved
          .filter((endpoint) => endpoint.isOwn && endpoint.address)
          .map((endpoint) => endpoint.poolId),
      );
      const seen = new Set<string>();
      return resolved.filter((endpoint) => {
        if (
          endpoint.isOwn &&
          !endpoint.address &&
          poolsWithOwnAddress.has(endpoint.poolId)
        ) {
          return false;
        }
        const key = endpoint.address ?? `pool:${endpoint.poolLabel ?? ''}`;
        if (seen.has(key)) return false;
        seen.add(key);
        return true;
      });
    };
    return { from: resolve('from'), to: resolve('to') };
  }, [
    historyTx?.decodedTx.actions,
    historyTx?.decodedTx.owner,
    intl,
    isLocalWalletHistory,
    isSentFromThisWallet,
    localWalletHistoryFlow,
    txDetails?.sends,
    txDetails?.receives,
    vaultSettings?.localWallet,
  ]);
  const hasWalletIO =
    txDetails?.inputOutputSource === 'account' &&
    !!(txDetails.sends?.length || txDetails.receives?.length);
  const showUTXOs =
    !localWalletHistoryFlow ||
    hasWalletIO ||
    localWalletHistoryFlow.from.length > 0 ||
    localWalletHistoryFlow.to.length > 0;

  const renderTxFlow = useCallback(() => {
    const action = historyTx?.decodedTx.actions[0];

    if (localWalletHistoryFlow) {
      const senderUnknownDescription = (
        <SizableText color="$textSubdued" size="$bodySm">
          {intl.formatMessage({
            id: ETranslations.privacy_history_sender_unknown__desc,
          })}
        </SizableText>
      );
      const publicLocalWalletPoolId = vaultSettings?.localWallet?.pools?.find(
        (pool) => pool.kind === 'public',
      )?.id;
      // A private address the chain does not show; this wallet read it.
      const localRecipientDescription = (
        <XStack gap="$1.5" alignItems="center">
          <Icon name="ShieldOutline" size="$4" color="$iconSubdued" />
          <SizableText color="$textSubdued" size="$bodySm" flexShrink={1}>
            {intl.formatMessage({
              id: ETranslations.privacy_history_local_recipient__desc,
            })}
          </SizableText>
        </XStack>
      );
      return (
        <>
          {!isSentFromThisWallet &&
          !localWalletHistoryFlow.from.length &&
          !localWalletEndpoints?.from.length ? (
            <InfoItem
              label={intl.formatMessage({ id: ETranslations.global_from })}
              renderContent={intl.formatMessage({
                id: ETranslations.global_unknown,
              })}
              description={senderUnknownDescription}
            />
          ) : null}
          {(['from', 'to'] as const).map((direction) => {
            const label = intl.formatMessage({
              id:
                direction === 'from'
                  ? ETranslations.global_from
                  : ETranslations.global_to,
            });
            const endpoints = localWalletEndpoints?.[direction] ?? [];
            // As on BTC, several outside senders show as a count; Inputs &
            // Outputs lists them.
            const senderAddresses =
              direction === 'from'
                ? endpoints.filter(
                    (endpoint) =>
                      endpoint.isPublic && !endpoint.isOwn && endpoint.address,
                  )
                : [];
            const collapsedSenders =
              senderAddresses.length > 1 ? senderAddresses : [];
            return (
              <Fragment key={direction}>
                {endpoints.map((endpoint) => {
                  if (collapsedSenders.includes(endpoint)) {
                    return endpoint === collapsedSenders[0] ? (
                      <InfoItem
                        key="senders"
                        testID="history-details-from-addresses"
                        label={label}
                        renderContent={intl.formatMessage(
                          { id: ETranslations.explore_addresses_count },
                          { number: collapsedSenders.length },
                        )}
                      />
                    ) : null;
                  }
                  if (!endpoint.address) {
                    return (
                      <InfoItem
                        key={`pool-${endpoint.poolLabel}`}
                        testID={`history-details-${direction}-pool`}
                        label={label}
                        renderContent={endpoint.poolLabel}
                        description={
                          direction === 'from' &&
                          !endpoint.isOwn &&
                          !isSentFromThisWallet
                            ? senderUnknownDescription
                            : undefined
                        }
                      />
                    );
                  }
                  let description: ReactNode;
                  // Our transparent address is public on chain; only a private one is this wallet's record.
                  const isPublicAddress =
                    endpoint.isPublic ||
                    (endpoint.isOwn &&
                      endpoint.poolId !== undefined &&
                      endpoint.poolId === publicLocalWalletPoolId);
                  if (isPublicAddress) {
                    description = (
                      <AddressInfo
                        address={endpoint.address}
                        networkId={networkId}
                        accountId={accountId}
                        allowClickAccountNameSwitch={
                          allowClickAccountNameSwitch
                        }
                        addressMap={addressMap}
                      />
                    );
                  } else {
                    // A private address, ours or a recipient's, named by its account or address book
                    // entry as a public one is.
                    description = (
                      <YStack gap="$1.5">
                        <AddressInfo
                          address={endpoint.address}
                          networkId={networkId}
                          accountId={accountId}
                          allowClickAccountNameSwitch={
                            allowClickAccountNameSwitch
                          }
                        />
                        {localRecipientDescription}
                      </YStack>
                    );
                  }
                  let testID: string | undefined;
                  if (endpoint.isOwn) {
                    testID = `history-details-${direction}-own`;
                  } else if (!endpoint.isPublic) {
                    testID = `history-details-${direction}-recipient`;
                  }
                  return (
                    <InfoItem
                      key={`endpoint-${endpoint.address}`}
                      testID={testID}
                      label={label}
                      renderContent={endpoint.address}
                      showCopy
                      description={description}
                    />
                  );
                })}
              </Fragment>
            );
          })}
        </>
      );
    }

    if (action?.assetTransfer?.isInternalSwap) {
      const { from, to, swapReceivedAddress, swapReceivedNetworkId } =
        action.assetTransfer;
      return (
        <>
          {to ? (
            <InfoItem
              label={intl.formatMessage({
                id: ETranslations.interact_with_contract,
              })}
              renderContent={to}
              showCopy
              description={
                <AddressInfo
                  address={to}
                  networkId={networkId}
                  accountId={accountId}
                  allowClickAccountNameSwitch={allowClickAccountNameSwitch}
                  addressMap={addressMap}
                />
              }
            />
          ) : null}
          <InfoItem
            label={intl.formatMessage({
              id: ETranslations.swap_history_detail_pay_address,
            })}
            renderContent={from}
            showCopy
            description={
              <AddressInfo
                address={from}
                networkId={networkId}
                accountId={accountId}
                allowClickAccountNameSwitch={allowClickAccountNameSwitch}
                addressMap={addressMap}
              />
            }
          />
          <InfoItem
            label={intl.formatMessage({
              id: ETranslations.swap_history_detail_received_address,
            })}
            renderContent={swapReceivedAddress}
            showCopy
            description={
              <AddressInfo
                address={swapReceivedAddress ?? ''}
                networkId={swapReceivedNetworkId ?? ''}
                accountId={accountId}
                allowClickAccountNameSwitch={allowClickAccountNameSwitch}
                addressMap={addressMap}
              />
            }
          />
        </>
      );
    }

    if (vaultSettings?.isUtxo && !txAddresses?.isSingleTransfer) return null;
    if (
      txAddresses?.from &&
      txAddresses?.to &&
      (txAddresses?.isSingleTransfer ||
        (txAddresses?.isSingleFrom && txAddresses?.isSingleTo))
    ) {
      return (
        <>
          <InfoItem
            label={intl.formatMessage({ id: ETranslations.global_from })}
            renderContent={txAddresses.from}
            showCopy
            description={
              <AddressInfo
                address={txAddresses.from}
                networkId={networkId}
                accountId={accountId}
                allowClickAccountNameSwitch={allowClickAccountNameSwitch}
                addressMap={addressMap}
              />
            }
          />
          <InfoItem
            label={intl.formatMessage({ id: ETranslations.global_to })}
            renderContent={txAddresses.to}
            showCopy
            description={
              <AddressInfo
                address={txAddresses.to}
                networkId={networkId}
                accountId={accountId}
                allowClickAccountNameSwitch={allowClickAccountNameSwitch}
                addressMap={addressMap}
              />
            }
          />
        </>
      );
    }

    if (txAddresses?.to) {
      return (
        <InfoItem
          label={intl.formatMessage({
            id: ETranslations.interact_with_contract,
          })}
          renderContent={txAddresses.to}
          description={
            <AddressInfo
              address={txAddresses.to}
              networkId={networkId}
              accountId={accountId}
              allowClickAccountNameSwitch={allowClickAccountNameSwitch}
              addressMap={addressMap}
            />
          }
          showCopy
        />
      );
    }
  }, [
    historyTx?.decodedTx.actions,
    vaultSettings?.isUtxo,
    txAddresses?.isSingleTransfer,
    txAddresses?.from,
    txAddresses?.to,
    txAddresses?.isSingleFrom,
    txAddresses?.isSingleTo,
    intl,
    networkId,
    accountId,
    allowClickAccountNameSwitch,
    addressMap,
    localWalletHistoryFlow,
    localWalletEndpoints,
    isSentFromThisWallet,
    vaultSettings?.localWallet?.pools,
  ]);

  const renderTxApproveFor = useCallback(() => {
    const approve = historyTx?.decodedTx.actions[0]?.tokenApprove;

    if (approve) {
      return (
        <InfoItem
          label={intl.formatMessage({
            id: ETranslations.global_for,
          })}
          renderContent={approve.spender}
          showCopy
          description={
            <AddressInfo
              address={approve.spender}
              networkId={networkId}
              accountId={accountId}
              addressMap={addressMap}
            />
          }
        />
      );
    }
  }, [historyTx?.decodedTx.actions, intl, networkId, accountId, addressMap]);

  const renderTxMetaInfo = useCallback(() => {
    const components = getHistoryTxMeta({ impl: network?.impl ?? '' });
    const TxFlow = components?.[EHistoryTxDetailsBlock.Flow];
    const TxAttributes = components?.[EHistoryTxDetailsBlock.Attributes];

    return (
      <>
        {TxFlow && historyTx?.decodedTx ? (
          <TxFlow decodedTx={historyTx?.decodedTx} addressMap={addressMap} />
        ) : (
          renderTxFlow()
        )}
        {renderTxApproveFor()}
        {TxAttributes && historyTx?.decodedTx ? (
          <TxAttributes
            decodedTx={historyTx?.decodedTx}
            txDetails={txDetails}
          />
        ) : null}
      </>
    );
  }, [
    historyTx?.decodedTx,
    network?.impl,
    renderTxApproveFor,
    renderTxFlow,
    txDetails,
    addressMap,
  ]);

  const txInfo = getHistoryTxDetailInfo({
    txDetails,
    historyTx,
  });
  const { result: nativeFeeToken } = usePromiseResult(async () => {
    const token = await backgroundApiProxy.serviceToken.getNativeToken({
      accountId,
      networkId,
      tokenInfoOnly: true,
    });
    setHistoryNativeSymbol(networkId, token?.symbol);
    return { networkId, symbol: token?.symbol };
  }, [accountId, networkId]);
  const feeTokenSymbol =
    historyTx?.decodedTx.feeInfo?.common?.nativeSymbol ||
    (nativeFeeToken?.networkId === networkId && nativeFeeToken?.symbol) ||
    // The list this was opened from has read it already: the fee shows on open, as in the released app (OK-69449).
    getHistoryNativeSymbol(networkId) ||
    ([getNetworkIdsMap().eth, getNetworkIdsMap().mantapacific].includes(
      networkId,
    )
      ? 'ETH'
      : undefined);

  // Today's page shows the fee subdued; the new one as a row's value (S8.1).
  const renderFeeInfo = useCallback(
    ({
      valueColor = '$textSubdued',
      keepLeadingZero,
      size = '$bodyMd',
    }: {
      valueColor?: '$text' | '$textSubdued';
      // The new layout writes a small fee in full, as the confirm page does, rather than as 0.0₅5 (5d).
      keepLeadingZero?: boolean;
      // A step stronger as a row's value in the desktop modal.
      size?: '$bodyMd' | '$bodyMdMedium';
    } = {}) => {
      // A private receive funded by someone else's transparent inputs has a fee this wallet cannot see;
      // only a loaded detail can tell.
      if (
        isLocalWalletHistory &&
        isNil(txInfo?.gasFee) &&
        isLoading === false
      ) {
        return (
          <SizableText size={size} color="$textSubdued">
            {intl.formatMessage({ id: ETranslations.global_unknown })}
          </SizableText>
        );
      }
      if (!feeTokenSymbol) {
        return (
          <SizableText size={size} color={valueColor}>
            --
          </SizableText>
        );
      }
      const gasFeeDisplayValues = getHistoryFeeDisplayValues({
        gasFee: txInfo?.feeInNative,
        gasFeeFiatValue: txInfo?.feeFiatValue,
      });
      const gasFeeTextColor = gasFeeDisplayValues.isRefunded
        ? '$textSuccess'
        : valueColor;

      return (
        <XStack alignItems="center">
          {gasFeeDisplayValues.isRefunded ? (
            <SizableText size={size} color={gasFeeTextColor}>
              +
            </SizableText>
          ) : null}
          <NumberSizeableTextWrapper
            formatter="balance"
            size={size}
            color={gasFeeTextColor}
            formatterOptions={{
              tokenSymbol: feeTokenSymbol,
              keepLeadingZero,
            }}
          >
            {gasFeeDisplayValues.gasFee}
          </NumberSizeableTextWrapper>
          {!isNil(gasFeeDisplayValues.gasFeeFiatValue) ? (
            <SizableText size={size} color={gasFeeTextColor} ml="$1">
              (
              <NumberSizeableTextWrapper
                formatter="value"
                formatterOptions={{ currency: settings.currencyInfo.symbol }}
                size={size}
                color={gasFeeTextColor}
              >
                {gasFeeDisplayValues.gasFeeFiatValue ?? '0'}
              </NumberSizeableTextWrapper>
              )
            </SizableText>
          ) : null}
          {gasFeeDisplayValues.isRefunded ? (
            <SizableText size={size} color={gasFeeTextColor} ml="$1">
              ·{' '}
              {intl.formatMessage({
                id: ETranslations.sui_rebate_refunded,
              })}
            </SizableText>
          ) : null}
        </XStack>
      );
    },
    [
      intl,
      isLoading,
      isLocalWalletHistory,
      feeTokenSymbol,
      settings.currencyInfo.symbol,
      txInfo?.gasFee,
      txInfo?.feeInNative,
      txInfo?.feeFiatValue,
    ],
  );

  // The new history detail (S8.1), behind the new confirm page's dev setting: what moved leads, every asset of it.
  const newLayoutHero = useMemo((): IHistoryDetailsHero | undefined => {
    if (!cappedAssetChange) {
      return undefined;
    }
    // A private transfer the wallet couldn't read: the chain doesn't show what moved, so the lead says it is private.
    if (starknetPrivateTx.isPrivateTransfer && !starknetPrivateTx.tx) {
      return {
        rows: [
          {
            kind: 'note',
            icon: 'LockOutline',
            text: intl.formatMessage({
              id: ETranslations.private_send_private_option,
            }),
          },
        ],
      };
    }
    const { visibleRows, approves, overflowCount, overflowIsNFT } =
      cappedAssetChange;
    const rows: IHistoryDetailsHeroRow[] = visibleRows.map(
      ({ transfer, direction }) => {
        const amount = new BigNumber(transfer.amount).abs();
        // An amount not read yet stays empty: the line writes a dash for it, as today's page does, and no worth.
        const isRead = Boolean(transfer.amount) && amount.isFinite();
        return {
          kind: 'transfer',
          icon: transfer.icon,
          isNFT: transfer.isNFT,
          // An NFT is named by its name, as today's page and the confirm page name it.
          symbol: transfer.isNFT ? transfer.name : transfer.symbol,
          amount: isRead ? amount.toFixed() : '',
          direction,
          fiatValue:
            !isRead || isNil(transfer.price)
              ? undefined
              : amount.times(transfer.price).toFixed(),
        };
      },
    );
    if (overflowCount > 0) {
      // Past 6 rows the rest fold into one; NFTs take the same words as other assets (5d).
      rows.push({
        kind: 'overflow',
        isNFT: overflowIsNFT,
        text: formatTransferOverflowLabel({
          count: overflowCount,
          isNFT: false,
          intl,
        }),
      });
    }
    // Approvals come after the folded rest, as on today's page.
    approves.forEach((approve) => {
      const allowance = new BigNumber(approve.amount).abs();
      let text = intl.formatMessage(
        { id: ETranslations.form__approve_str },
        { amount: allowance.toFixed(), symbol: approve.symbol },
      );
      if (allowance.isZero()) {
        text = intl.formatMessage(
          { id: ETranslations.global_revoke_approve },
          { symbol: approve.symbol },
        );
      } else if (approve.isInfiniteAmount) {
        text = `${intl.formatMessage({
          id: ETranslations.swap_page_provider_approve_amount_un_limit,
        })} ${approve.symbol}`;
      }
      rows.push({
        kind: 'approval',
        icon: approve.icon ?? '',
        text,
        hasAmount: !allowance.isZero(),
      });
    });
    // Nothing moved that could be read: the hero says so (result card 4, history 3.6).
    return { rows };
  }, [
    cappedAssetChange,
    intl,
    starknetPrivateTx.isPrivateTransfer,
    starknetPrivateTx.tx,
  ]);
  const isNewLayoutSetting = getDevSettingsNewConfirmLayout(devSettings);
  // With the new layout on, the page waits for its network and the chain's settings before it picks one, so a slow
  // phone never shows today's page first and then swaps it for the new one.
  const isLayoutUndecided =
    isNewLayoutSetting &&
    Boolean(historyTx) &&
    (!network || !vaultSettings || starknetPrivateTx.isResolving);
  const isNewLayout = Boolean(
    isNewLayoutSetting &&
    historyTx &&
    newLayoutHero &&
    network &&
    vaultSettings &&
    // A chain with rows of its own goes to the new layout once the new layout carries them.
    (NEW_LAYOUT_CHAIN_ROW_IMPLS.has(network.impl) ||
      isEmpty(getHistoryTxMeta({ impl: network.impl }))),
  );
  // In the desktop modal the new page's values read a step stronger, as the confirmation's do: the fee's too.
  const isConfirmWide = useConfirmModalSize(isNewLayout).isWide;
  // Received when everything that moved came in.
  const heroDirections = (newLayoutHero?.rows ?? []).flatMap((row) =>
    row.kind === 'transfer' ? [row.direction] : [],
  );
  const isReceived =
    heroDirections.length > 0 &&
    heroDirections.every((direction) => direction === EDecodedTxDirection.IN);
  // A Bitcoin account's own row names the address this transaction used, not the account's current receive address
  // (OK-69498). Only Bitcoin, where the wallet can tell its own addresses; other networks keep the account's address.
  const ownUtxoAddressRead = useMemo(
    () =>
      networkUtils.isBTCNetwork(networkId) && historyTx
        ? getUtxoHistoryOwnAddress({
            decodedTx: historyTx.decodedTx,
            isReceived,
          })
        : undefined,
    [historyTx, isReceived, networkId],
  );
  // The history server marks which side is the account's, so an address it names is shown and copied under the
  // account's name only once the wallet's own data says it is the account's. Until then, or if it doesn't, the row
  // names the account alone. Only the address the wallet holds for this account on this network counts as its own at
  // a glance: never one the page was opened with (a notification supplies that one), nor data still held for an
  // earlier account. A check answers for the account, network and address it was asked about, and no other.
  const walletAccountAddress =
    account?.id === accountId && network?.id === networkId
      ? account.address
      : undefined;
  const ownUtxoAddressKey = [accountId, networkId, ownUtxoAddressRead].join(
    '|',
  );
  const { result: ownUtxoAddressChecked, run: recheckOwnUtxoAddress } =
    usePromiseResult(
      async () => {
        if (!ownUtxoAddressRead) return undefined;
        if (ownUtxoAddressRead === walletAccountAddress) {
          return ownUtxoAddressKey;
        }
        // A check that fails says no.
        const owned = await backgroundApiProxy.serviceFreshAddress
          .isBtcAccountAddress({
            accountId,
            networkId,
            address: ownUtxoAddressRead,
          })
          .catch(() => false);
        return owned ? ownUtxoAddressKey : undefined;
      },
      [
        ownUtxoAddressRead,
        ownUtxoAddressKey,
        walletAccountAddress,
        accountId,
        networkId,
      ],
      // A sync that lands while the page is hidden or the wallet is locked is checked when the page comes back.
      { revalidateOnFocus: true },
    );
  // An address the wallet hadn't synced yet when the page opened is checked again once it has.
  useEffect(() => {
    const recheck = () => {
      void recheckOwnUtxoAddress();
    };
    appEventBus.on(EAppEventBusNames.BtcFreshAddressUpdated, recheck);
    return () => {
      appEventBus.off(EAppEventBusNames.BtcFreshAddressUpdated, recheck);
    };
  }, [recheckOwnUtxoAddress]);
  const ownUtxoAddress =
    ownUtxoAddressRead &&
    ownUtxoAddressRead !== walletAccountAddress &&
    ownUtxoAddressChecked !== ownUtxoAddressKey
      ? null
      : ownUtxoAddressRead;
  const newLayoutCounterpartyRead = useMemo(() => {
    const describe = (address: string, addressNetworkId = networkId) => (
      <HistoryAddressInfo
        address={address}
        networkId={addressNetworkId}
        accountId={accountId}
        allowClickAccountNameSwitch={allowClickAccountNameSwitch}
        addressMap={addressMap}
      />
    );
    const approve = historyTx?.decodedTx.actions[0]?.tokenApprove;
    if (approve?.spender) {
      return {
        // A zero allowance is a revoke: its spender is the one revoked from, as on the confirm page and its own hero.
        label: intl.formatMessage({
          id: new BigNumber(approve.amount).isZero()
            ? ETranslations.sig_revoke_from_label
            : ETranslations.sig_approve_to_label,
        }),
        address: approve.spender,
        description: describe(approve.spender),
      };
    }
    // Cardano and Dynex name the other side by the transaction's signer and recipient, as today's page does.
    const { signer, to: recipient } = historyTx?.decodedTx ?? {};
    if (
      (network?.impl === IMPL_ADA || network?.impl === IMPL_DNX) &&
      signer &&
      recipient
    ) {
      const address = isReceived ? signer : recipient;
      return {
        label: intl.formatMessage({
          id: isReceived ? ETranslations.global_from : ETranslations.global_to,
        }),
        address,
        description: describe(address),
      };
    }
    // A Starknet private transfer read with the account's keys names its other side as today's page does: the private
    // sender of a receipt, not the public signer that carried it.
    if (starknetPrivateTx.tx) {
      const ends = getStarknetPrivateTransferEnds(
        starknetPrivateTx.tx.decodedTx,
      );
      const address = isReceived ? ends.from : ends.to;
      if (ends.primary && address) {
        return {
          label: intl.formatMessage({
            id: isReceived
              ? ETranslations.global_from
              : ETranslations.global_to,
          }),
          address,
          description: describe(address),
        };
      }
    }
    // Bitcoin and the like show the other side only when it is one address; a payment that sends change back has
    // more than one, and then there is no From or To (5b).
    if (vaultSettings?.isUtxo && !txAddresses?.isSingleTransfer) {
      return undefined;
    }
    if (
      txAddresses?.from &&
      txAddresses?.to &&
      (txAddresses.isSingleTransfer ||
        (txAddresses.isSingleFrom && txAddresses.isSingleTo))
    ) {
      const address = isReceived ? txAddresses.from : txAddresses.to;
      return {
        label: intl.formatMessage({
          id: isReceived ? ETranslations.global_from : ETranslations.global_to,
        }),
        address,
        description: describe(address),
      };
    }
    if (txAddresses?.to) {
      return {
        // Named as on the confirm page: today's "Interact with (To)" became the contract it interacted with.
        label: intl.formatMessage({
          id: ETranslations.sig_interact_contract_label,
        }),
        address: txAddresses.to,
        description: describe(txAddresses.to),
      };
    }
    return undefined;
  }, [
    accountId,
    addressMap,
    allowClickAccountNameSwitch,
    historyTx?.decodedTx,
    intl,
    isReceived,
    network?.impl,
    networkId,
    starknetPrivateTx.tx,
    txAddresses,
    vaultSettings?.isUtxo,
  ]);
  // A Starknet private transfer's other side stays in the wallet, however the transaction came here (read on this page,
  // or already read by the token's private history): no explorer is asked about it.
  const isStarknetPrivateTransfer =
    readStarknetPrivacyBlock(historyTx?.decodedTx.extraInfo)?.kind ===
    'transfer';
  const newLayoutCounterparty = useMemo(
    () =>
      newLayoutCounterpartyRead && isStarknetPrivateTransfer
        ? { ...newLayoutCounterpartyRead, isPrivate: true }
        : newLayoutCounterpartyRead,
    [isStarknetPrivateTransfer, newLayoutCounterpartyRead],
  );
  // A privacy chain names each side as today's page does (an address it may show, or a pool), and splits them as every
  // chain's are split (S8.1): the other side among the rows, the wallet's own under Show more.
  const newLayoutEndpoints = useMemo(() => {
    if (!localWalletHistoryFlow || !localWalletEndpoints) {
      return undefined;
    }
    const senderUnknown = (
      <SizableText color="$textSubdued" size="$bodySm" textAlign="right">
        {intl.formatMessage({
          id: ETranslations.privacy_history_sender_unknown__desc,
        })}
      </SizableText>
    );
    const toRows = (direction: 'from' | 'to') => {
      const label = intl.formatMessage({
        id:
          direction === 'from'
            ? ETranslations.global_from
            : ETranslations.global_to,
      });
      const rows: IHistoryDetailsEndpoint[] = [];
      if (
        direction === 'from' &&
        !isSentFromThisWallet &&
        !localWalletHistoryFlow.from.length &&
        !localWalletEndpoints.from.length
      ) {
        rows.push({
          label,
          testID: 'history-details-from-unknown',
          text: intl.formatMessage({ id: ETranslations.global_unknown }),
          description: senderUnknown,
        });
      }
      localWalletEndpoints[direction].forEach((endpoint) => {
        if (!endpoint.address) {
          rows.push({
            label,
            testID: `history-details-${direction}-pool`,
            text: endpoint.poolLabel ?? '',
            description:
              direction === 'from' && !endpoint.isOwn && !isSentFromThisWallet
                ? senderUnknown
                : undefined,
          });
          return;
        }
        let description: ReactNode;
        if (endpoint.isPublic) {
          description = (
            <HistoryAddressInfo
              address={endpoint.address}
              networkId={networkId}
              accountId={accountId}
              allowClickAccountNameSwitch={allowClickAccountNameSwitch}
              addressMap={addressMap}
            />
          );
        } else if (endpoint.isOwn) {
          description = (
            <SizableText color="$textSubdued" size="$bodySm">
              {endpoint.poolLabel}
            </SizableText>
          );
        } else {
          description = (
            <XStack gap="$1.5" alignItems="center">
              <Icon name="ShieldOutline" size="$4" color="$iconSubdued" />
              <SizableText color="$textSubdued" size="$bodySm" flexShrink={1}>
                {intl.formatMessage({
                  id: ETranslations.privacy_history_local_recipient__desc,
                })}
              </SizableText>
            </XStack>
          );
        }
        let testID: string | undefined;
        if (endpoint.isOwn) {
          testID = `history-details-${direction}-own`;
        } else if (!endpoint.isPublic) {
          testID = `history-details-${direction}-recipient`;
        }
        rows.push({
          label,
          testID,
          address: endpoint.address,
          hasExplorer: endpoint.isPublic,
          description,
        });
      });
      return rows;
    };
    const from = toRows('from');
    const to = toRows('to');
    return isSentFromThisWallet
      ? { main: to, own: from }
      : { main: from, own: to };
  }, [
    accountId,
    addressMap,
    allowClickAccountNameSwitch,
    intl,
    isSentFromThisWallet,
    localWalletEndpoints,
    localWalletHistoryFlow,
    networkId,
  ]);
  // A Lightning payment names only this wallet's side, by its account (5d, as today): From when it paid, To when it was
  // paid; an invoice has no other address to show.
  const newLayoutLightningEndpoints = useMemo(() => {
    if (
      network?.impl !== IMPL_LIGHTNING &&
      network?.impl !== IMPL_LIGHTNING_TESTNET
    ) {
      return undefined;
    }
    const action = historyTx?.decodedTx.actions[0];
    if (action?.type !== EDecodedTxActionType.ASSET_TRANSFER) {
      return undefined;
    }
    const isPaidIn = !!action.assetTransfer?.receives.length;
    return {
      main: [
        {
          label: intl.formatMessage({
            id: isPaidIn ? ETranslations.global_to : ETranslations.global_from,
          }),
          text: account?.name ?? '',
          description: (
            <HistoryAddressInfo
              address={account?.addressDetail?.normalizedAddress ?? ''}
              accountId={accountId}
              networkId={networkId}
            />
          ),
        },
      ],
      own: [],
    };
  }, [
    account?.addressDetail?.normalizedAddress,
    account?.name,
    accountId,
    historyTx?.decodedTx.actions,
    intl,
    network?.impl,
    networkId,
  ]);
  // An in-app swap keeps today's three rows (5d): the contract, the address that paid and the address that received,
  // which may be on another network; a row offers its explorer only on this one's.
  const newLayoutSwapEndpoints = useMemo(() => {
    const transfer = historyTx?.decodedTx.actions[0]?.assetTransfer;
    if (!transfer?.isInternalSwap) {
      return undefined;
    }
    const { from, to, swapReceivedAddress, swapReceivedNetworkId } = transfer;
    const describe = (address: string, addressNetworkId: string) => (
      <HistoryAddressInfo
        address={address}
        networkId={addressNetworkId}
        accountId={accountId}
        allowClickAccountNameSwitch={allowClickAccountNameSwitch}
        addressMap={addressMap}
      />
    );
    const main: IHistoryDetailsEndpoint[] = [];
    if (to) {
      main.push({
        label: intl.formatMessage({
          id: ETranslations.sig_interact_contract_label,
        }),
        address: to,
        hasExplorer: true,
        description: describe(to, networkId),
      });
    }
    if (from) {
      main.push({
        label: intl.formatMessage({
          id: ETranslations.swap_history_detail_pay_address,
        }),
        address: from,
        hasExplorer: true,
        description: describe(from, networkId),
      });
    }
    if (swapReceivedAddress) {
      const receivedNetworkId = swapReceivedNetworkId || networkId;
      main.push({
        label: intl.formatMessage({
          id: ETranslations.swap_history_detail_received_address,
        }),
        address: swapReceivedAddress,
        networkId: receivedNetworkId,
        hasExplorer: receivedNetworkId === networkId,
        description: describe(swapReceivedAddress, receivedNetworkId),
      });
    }
    return { main, own: [] };
  }, [
    accountId,
    addressMap,
    allowClickAccountNameSwitch,
    historyTx?.decodedTx.actions,
    intl,
    networkId,
  ]);
  // Bitcoin and the like: the page of its inputs and outputs, as today's button opens it (hidden while confirming on
  // chains that leave it out until then).
  const hasInputsOutputs = Boolean(
    showUTXOs &&
    vaultSettings?.isUtxo &&
    (historyTx?.decodedTx.status !== EDecodedTxStatus.Pending ||
      !vaultSettings.hideTxUtxoListWhenPending),
  );
  // A chain's own rows (5d): XRP, Cosmos, TON and Stellar call the memo a tag as the send page does (Algorand keeps
  // Note), XRP's ledger numbers fold under Show more, Dynex keeps its payment ID and a Lightning payment its
  // description and preimage.
  const newLayoutChainRows = useMemo(() => {
    const rows: { label: string; value: string; isLong?: boolean }[] = [];
    const more: { label: string; value: string }[] = [];
    const extraInfo = historyTx?.decodedTx.extraInfo;
    const tagLabel = intl.formatMessage({ id: ETranslations.send_tag });
    switch (network?.impl) {
      case IMPL_XRP: {
        const xrp = extraInfo as IDecodedTxExtraXrp | null | undefined;
        if (xrp?.destinationTag) {
          rows.push({ label: tagLabel, value: `${xrp.destinationTag}` });
        }
        if (xrp?.ledgerIndex) {
          more.push({
            label: intl.formatMessage({
              id: ETranslations.wallet_ledger_index,
            }),
            value: `${xrp.ledgerIndex}`,
          });
        }
        if (xrp?.lastLedgerSequence) {
          more.push({
            label: intl.formatMessage({
              id: ETranslations.wallet_last_ledger_sequence,
            }),
            value: `${xrp.lastLedgerSequence}`,
          });
        }
        break;
      }
      case IMPL_COSMOS:
      case IMPL_TON:
      case IMPL_STELLAR: {
        const memo = (
          extraInfo as
            | IDecodedTxExtraCosmos
            | IDecodedTxExtraTon
            | IDecodedTxExtraStellar
            | null
            | undefined
        )?.memo;
        if (memo) {
          rows.push({ label: tagLabel, value: memo });
        }
        break;
      }
      case IMPL_ALGO: {
        const note = (extraInfo as IDecodedTxExtraAlgo | null | undefined)
          ?.note;
        if (!isNil(note)) {
          rows.push({
            label: intl.formatMessage({ id: ETranslations.global_Note }),
            value: `${note}(${Buffer.from(note).toString('base64')})`,
          });
        }
        break;
      }
      case IMPL_DNX: {
        const paymentId = (extraInfo as { paymentId?: string } | null)
          ?.paymentId;
        if (paymentId) {
          rows.push({
            label: intl.formatMessage({
              id: ETranslations.tx_history_payment_id__title,
            }),
            value: paymentId,
            isLong: true,
          });
        }
        break;
      }
      case IMPL_LIGHTNING:
      case IMPL_LIGHTNING_TESTNET: {
        const lightning = extraInfo as
          | IDecodedTxExtraLightning
          | null
          | undefined;
        if (lightning?.description) {
          rows.push({
            label: intl.formatMessage({ id: ETranslations.global_description }),
            value: lightning.description,
          });
        }
        const preimage = lightning?.preImage || txDetails?.preimage;
        if (lightning && preimage) {
          rows.push({
            label: intl.formatMessage({
              id: ETranslations.tx_history_preimage__title,
            }),
            value: preimage,
            isLong: true,
          });
        }
        break;
      }
      default:
        break;
    }
    return { rows, more };
  }, [
    historyTx?.decodedTx.extraInfo,
    intl,
    network?.impl,
    txDetails?.preimage,
  ]);
  // Tron: the energy and bandwidth it used, between the network and the fee as on the confirm page (7a).
  const historyTxStatus = historyTx?.decodedTx.status;
  const newLayoutFeeRows = useMemo(() => {
    if (network?.impl !== IMPL_TRON) {
      return undefined;
    }
    // A confirmed transaction's use comes with its details, read after the page shows: the row waits in place, so the
    // fee and the rest under it don't move down when it lands.
    if (
      !txDetails &&
      isLoading !== false &&
      historyTxStatus === EDecodedTxStatus.Confirmed
    ) {
      return [
        {
          label: intl.formatMessage({ id: ETranslations.global_resources }),
          value: undefined,
        },
      ];
    }
    const usage = getTronResourceUsage(txDetails?.receipt);
    if (!usage) {
      return undefined;
    }
    return [
      {
        label: intl.formatMessage({ id: ETranslations.global_resources }),
        // As on the confirm page: a transfer that used no energy (TRX) says only its bandwidth.
        value: formatTronResources(intl, usage),
      },
    ];
  }, [historyTxStatus, intl, isLoading, network?.impl, txDetails]);
  const newLayoutMoreRows = useMemo(() => {
    const rows: { label: string; value?: string; onPress?: () => void }[] = [];
    if (vaultSettings?.nonceRequired && !isNil(txInfo?.nonce)) {
      rows.push({
        label: intl.formatMessage({ id: ETranslations.global_nonce }),
        value: String(txInfo?.nonce),
      });
    }
    const encodedTx = historyTx?.decodedTx.encodedTx as
      | IEncodedTxEvm
      | undefined;
    const gasLimit = encodedTx?.gasLimit ?? encodedTx?.gas;
    if (gasLimit && new BigNumber(gasLimit).isGreaterThan(0)) {
      rows.push({
        label: intl.formatMessage({ id: ETranslations.content__gas_limit }),
        value: new BigNumber(gasLimit).toFormat(),
      });
    }
    if (new BigNumber(txInfo?.blockHeight ?? 0).isGreaterThan(0)) {
      rows.push({
        label: intl.formatMessage({ id: ETranslations.global_block_height }),
        value: String(txInfo?.blockHeight),
      });
    }
    if (new BigNumber(txInfo?.confirmations ?? 0).isGreaterThan(0)) {
      rows.push({
        label: intl.formatMessage({ id: ETranslations.global_confirmations }),
        value: String(txInfo?.confirmations),
      });
    }
    rows.push(...newLayoutChainRows.more);
    if (hasInputsOutputs) {
      rows.push({
        label: `${intl.formatMessage({
          id: ETranslations.global_inputs,
        })} & ${intl.formatMessage({ id: ETranslations.global_outputs })}`,
        onPress: handleViewUTXOsOnPress,
      });
    }
    return rows;
  }, [
    handleViewUTXOsOnPress,
    hasInputsOutputs,
    newLayoutChainRows.more,
    historyTx?.decodedTx.encodedTx,
    intl,
    txInfo?.blockHeight,
    txInfo?.confirmations,
    txInfo?.nonce,
    vaultSettings?.nonceRequired,
  ]);
  const openAddressExplorer = useCallback(
    (address: string) => {
      void openExplorerAddressUrl({ networkId, address });
    },
    [networkId],
  );
  const openTxExplorer = useCallback(() => {
    void openTransactionDetailsUrl({ networkId: network?.id, txid });
  }, [network?.id, txid]);

  const renderNewHistoryDetails = () => {
    if (!newLayoutHero) {
      return null;
    }
    const { key, color, isConfirming, subtitle, badgeId } = resolveTxStatus();
    return (
      <HistoryDetailsLayout
        accountId={accountId}
        networkId={networkId}
        networkIcon={network?.logoURI}
        isAllNetworks={isAllNetworks}
        currencySymbol={settings.currencyInfo.symbol}
        hero={newLayoutHero}
        status={{
          label: intl.formatMessage({ id: key }),
          // Confirming reads as plain text by its spinner; the outcome takes its color.
          color: isConfirming ? '$text' : color,
          isConfirming,
          subtitle: subtitle
            ? intl.formatMessage({ id: subtitle.id }, subtitle.values)
            : undefined,
          badge: badgeId ? intl.formatMessage({ id: badgeId }) : undefined,
        }}
        time={txInfo?.date ?? '-'}
        feeRows={newLayoutFeeRows}
        detailRows={newLayoutChainRows.rows}
        feeLabel={intl.formatMessage({
          id:
            txInfo?.protocolFeeInNative === undefined
              ? ETranslations.swap_history_detail_network_fee
              : ETranslations.fee_fee,
        })}
        fee={renderFeeInfo({
          valueColor: '$text',
          keepLeadingZero: true,
          size: isConfirmWide ? '$bodyMdMedium' : '$bodyMd',
        })}
        counterparty={newLayoutCounterparty}
        endpoints={
          newLayoutEndpoints ??
          newLayoutSwapEndpoints ??
          newLayoutLightningEndpoints
        }
        isReceived={isReceived}
        // An account since removed has no name to show.
        isFromNotification={Boolean(notificationAccountId && account)}
        ownAddress={ownUtxoAddress}
        // A red or amber badge stands under the address.
        isFlaggedAddress={(address, addressNetworkId = networkId) => {
          const badge =
            addressMap?.[
              buildAddressMapInfoKey({ address, networkId: addressNetworkId })
            ];
          return badge?.type === 'critical' || badge?.type === 'warning';
        }}
        txid={txid}
        txKey={newLayoutXmrTxKey}
        onOpenAddressExplorer={
          vaultSettings?.hideBlockExplorer ? undefined : openAddressExplorer
        }
        onOpenTxExplorer={
          vaultSettings?.hideBlockExplorer ? undefined : openTxExplorer
        }
        extra={
          <>
            {/* A privacy chain's decrypted memo, as today's page shows it. */}
            {isLocalWalletHistory &&
            (txDetails?.memo || txDetails?.binaryMemos?.length) ? (
              <YStack py="$3">
                <ZcashMemo
                  text={txDetails.memo}
                  binaryMemos={txDetails.binaryMemos}
                />
              </YStack>
            ) : null}
            {accountId &&
            accountUtils.isWatchingAccount({ accountId }) ? null : (
              // Today's block carries its own page inset; the rows already have one, so it steps back out to line up.
              <YStack mx="$-5">
                <TxKYTRiskCheck
                  kyt={kytResult}
                  transfers={kytReceives}
                  networkName={network?.name}
                />
              </YStack>
            )}
          </>
        }
        moreRows={newLayoutMoreRows}
      />
    );
  };

  // While it is confirming, speeding it up and cancelling it are the page's footer (S8.1). Bitcoin has no cancel,
  // and once F2Pool speeds it up the footer looks its order up instead (5b).
  const renderNewHistoryFooter = () => {
    const buttons: ReactNode[] = [];
    if (canReplaceTx && canCancelTx) {
      if (cancelTxEnabled) {
        buttons.push(
          <Button
            key="cancel"
            testID="history-details-cancel-tx"
            size="large"
            variant="secondary"
            $md={{ flexGrow: 1, flexBasis: 0 }}
            onPress={() =>
              handleReplaceTx({ replaceType: EReplaceTxType.Cancel })
            }
          >
            {/* Not the page's close: it sends a transaction of its own, named as the page it opens. */}
            {intl.formatMessage({
              id: ETranslations.tx_confirm_cancel_transaction__title,
            })}
          </Button>,
        );
      }
      buttons.push(
        // Bitcoin's speed up lists its accelerators first; the menu wraps its button, so the button fills this instead.
        <Stack key="speedUp" $md={{ flexGrow: 1, flexBasis: 0 }}>
          <SpeedUpAction
            networkId={networkId}
            onSpeedUp={() =>
              handleReplaceTx({ replaceType: EReplaceTxType.SpeedUp })
            }
            buttonProps={{
              testID: 'history-details-speed-up-tx',
              size: 'large',
              variant: 'secondary',
            }}
          />
        </Stack>,
      );
    } else if (canReplaceTx && speedUpCancelEnabled) {
      buttons.push(
        <Button
          key="speedUpCancel"
          testID="history-details-speed-up-cancel-tx"
          size="large"
          variant="secondary"
          $md={{ flexGrow: 1, flexBasis: 0 }}
          onPress={() =>
            handleReplaceTx({ replaceType: EReplaceTxType.SpeedUp })
          }
        >
          {intl.formatMessage({ id: ETranslations.speed_up_cancellation })}
        </Button>,
      );
    }
    // Only while it is still confirming: a sped-up transaction that has landed needs no lookup.
    if (checkSpeedUpStateEnabled && resolveTxStatus().isConfirming) {
      buttons.push(
        <Button
          key="checkSpeedUpState"
          testID="history-details-check-speed-up-state"
          size="large"
          variant="secondary"
          $md={{ flexGrow: 1, flexBasis: 0 }}
          onPress={() => handleCheckSpeedUpState()}
        >
          {intl.formatMessage({
            id: ETranslations.tx_accelerate_order_inquiry_label,
          })}
        </Button>,
      );
    }
    if (!buttons.length) {
      return null;
    }
    return (
      <Page.Footer>
        <XStack gap="$3" p="$5" $gtMd={{ justifyContent: 'flex-end' }}>
          {buttons}
        </XStack>
      </Page.Footer>
    );
  };

  const renderHistoryDetails = useCallback(() => {
    // On the notification path no `historyTx` is passed in, so the detail is
    // fetched on mount. `isLoading` starts as `undefined` and, because the
    // request is debounced, only flips to `true` after the debounce window —
    // during that gap the previous `isLoading &&` guard fell through and
    // rendered the detail skeleton whose empty (undefined) status shows as
    // "Pending", flashing a brief "待处理" frame before the spinner. Treat
    // "fetch path, not yet initialized, loading not settled to false" as
    // loading so the spinner shows immediately and the pending placeholder is
    // never rendered.
    if (
      !historyTxParam &&
      initializedCurrency.current !== requestCurrency &&
      isLoading !== false
    ) {
      return (
        <Stack pt={240} justifyContent="center" alignItems="center">
          <Spinner size="large" />
        </Stack>
      );
    }

    return (
      <>
        {/* Part 1: What change */}
        <Stack testID="history-details-what-assets-change">
          {cappedAssetChange?.visibleRows.map(
            ({ transfer, direction }, index) => (
              <Fragment key={`asset-change-${index}`}>
                {renderAssetsChange({
                  transfers: [transfer],
                  approve: undefined,
                  direction,
                })}
              </Fragment>
            ),
          )}
          {cappedAssetChange && cappedAssetChange.overflowCount > 0 ? (
            <ListItem key="asset-change-overflow">
              <Stack
                w="$10"
                h="$10"
                borderRadius={cappedAssetChange.overflowIsNFT ? '$2' : '$full'}
                bg="$bgStrong"
                justifyContent="center"
                alignItems="center"
              >
                <Icon name="DotHorOutline" size="$7" color="$iconSubdued" />
              </Stack>
              <ListItem.Text
                flexGrow={1}
                flexBasis={0}
                primary={formatTransferOverflowLabel({
                  count: cappedAssetChange.overflowCount,
                  isNFT: cappedAssetChange.overflowIsNFT,
                  intl,
                })}
                primaryTextProps={{
                  numberOfLines: 1,
                  color: '$textSubdued',
                }}
              />
            </ListItem>
          ) : null}
          {cappedAssetChange?.approves.map((approve, index) => (
            <Fragment key={`asset-change-approve-${index}`}>
              {renderAssetsChange({
                transfers: undefined,
                approve,
                direction: undefined,
              })}
            </Fragment>
          ))}
        </Stack>

        {/* Part 2: Details */}
        <Stack testID="history-details-main-content">
          {/* Primary */}
          <InfoItemGroup>
            <InfoItem
              label={intl.formatMessage({ id: ETranslations.global_status })}
              renderContent={renderTxStatus()}
              compact
            />
            <InfoItem
              label={intl.formatMessage({ id: ETranslations.global_time })}
              renderContent={txInfo?.date}
              compact
            />
          </InfoItemGroup>

          {/* KYT Risk Check — hidden for watch-only accounts */}
          {accountId && accountUtils.isWatchingAccount({ accountId }) ? null : (
            <TxKYTRiskCheck
              kyt={kytResult}
              transfers={kytReceives}
              networkName={network?.name}
            />
          )}

          {/* Notification account */}
          {notificationAccountId ? (
            <NotificationAccountInfo
              notificationAccountId={notificationAccountId}
              networkId={networkId}
              allowClickAccountNameSwitch={allowClickAccountNameSwitch}
              addressMap={addressMap}
            />
          ) : null}

          {/* Secondary */}
          <Divider mx="$5" />
          <InfoItemGroup>
            {renderTxMetaInfo()}
            {isLocalWalletHistory &&
            (txDetails?.memo || txDetails?.binaryMemos?.length) ? (
              <Stack p="$2.5" width="100%">
                <ZcashMemo
                  text={txDetails.memo}
                  binaryMemos={txDetails.binaryMemos}
                />
              </Stack>
            ) : null}
            <InfoItem
              label={intl.formatMessage({
                id: ETranslations.global_transaction_id,
              })}
              renderContent={txid}
              showCopy
              openWithUrl={
                vaultSettings?.hideBlockExplorer
                  ? undefined
                  : () => {
                      void openTransactionDetailsUrl({
                        networkId: network?.id,
                        txid,
                      });
                    }
              }
            />
            <XmrTxKeyInfoItem
              xmrTxKeys={xmrTxKeys}
              testID="history-details-xmr-tx-key"
            />
            <InfoItem
              label={intl.formatMessage({
                id:
                  txInfo?.protocolFeeInNative === undefined
                    ? ETranslations.swap_history_detail_network_fee
                    : ETranslations.fee_fee,
              })}
              renderContent={renderFeeInfo()}
              compact
            />

            <InfoItem
              label={intl.formatMessage({
                id: ETranslations.global_network,
              })}
              renderContent={network?.name || '--'}
              compact
            />
            {new BigNumber(txInfo?.blockHeight ?? 0).isGreaterThan(0) ? (
              <InfoItem
                label={intl.formatMessage({
                  id: ETranslations.global_block_height,
                })}
                renderContent={String(txInfo?.blockHeight)}
                compact
              />
            ) : null}
            {vaultSettings?.nonceRequired && !isNil(txInfo?.nonce) ? (
              <InfoItem
                label="Nonce"
                renderContent={String(txInfo?.nonce)}
                compact
              />
            ) : null}

            {new BigNumber(txInfo?.confirmations ?? 0).isGreaterThan(0) ? (
              <InfoItem
                label={intl.formatMessage({
                  id: ETranslations.global_confirmations,
                })}
                renderContent={String(txInfo?.confirmations)}
                compact
              />
            ) : null}

            {showUTXOs &&
            vaultSettings?.isUtxo &&
            (historyTx?.decodedTx.status !== EDecodedTxStatus.Pending ||
              !vaultSettings.hideTxUtxoListWhenPending) ? (
              <InfoItem
                renderContent={
                  <Button
                    testID="asset-details-btn"
                    size="medium"
                    onPress={handleViewUTXOsOnPress}
                    variant="secondary"
                    iconAfter="ChevronRightSmallOutline"
                  >
                    {intl.formatMessage({
                      id: ETranslations.global_inputs,
                    })}{' '}
                    &{' '}
                    {intl.formatMessage({
                      id: ETranslations.global_outputs,
                    })}
                  </Button>
                }
              />
            ) : null}
          </InfoItemGroup>
        </Stack>
      </>
    );
  }, [
    requestCurrency,
    isLoading,
    historyTxParam,
    intl,
    renderTxStatus,
    txInfo?.protocolFeeInNative,
    txInfo?.date,
    txInfo?.blockHeight,
    txInfo?.nonce,
    txInfo?.confirmations,
    notificationAccountId,
    networkId,
    allowClickAccountNameSwitch,
    addressMap,
    renderTxMetaInfo,
    txDetails?.memo,
    txDetails?.binaryMemos,
    isLocalWalletHistory,
    txid,
    xmrTxKeys,
    vaultSettings?.hideBlockExplorer,
    vaultSettings?.nonceRequired,
    vaultSettings?.isUtxo,
    vaultSettings?.hideTxUtxoListWhenPending,
    showUTXOs,
    renderFeeInfo,
    network?.name,
    network?.id,
    historyTx?.decodedTx.status,
    handleViewUTXOsOnPress,
    renderAssetsChange,
    cappedAssetChange,
    kytResult,
    kytReceives,
    accountId,
  ]);

  const renderBody = () => {
    if (isLayoutUndecided) {
      return (
        <Stack pt={240} justifyContent="center" alignItems="center">
          <Spinner size="large" />
        </Stack>
      );
    }
    return isNewLayout ? renderNewHistoryDetails() : renderHistoryDetails();
  };

  return (
    <Page scrollEnabled>
      <Page.Header headerTitle={historyDetailsTitle} />
      <Page.Body testID="history-details-body">{renderBody()}</Page.Body>
      {isNewLayout ? renderNewHistoryFooter() : null}
    </Page>
  );
}

export default withBrowserProvider(HistoryDetails);
