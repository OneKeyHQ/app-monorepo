import { useCallback, useEffect, useMemo, useRef, useState } from 'react';

import { useNavigation, useRoute } from '@react-navigation/core';
import BigNumber from 'bignumber.js';
import { isNil } from 'lodash';
import { useIntl } from 'react-intl';

import type { IPageNavigationProp } from '@onekeyhq/components';
import {
  Button,
  Dialog,
  Divider,
  Icon,
  Image,
  Notice,
  NumberSizeableText,
  Page,
  SizableText,
  Stack,
  Toast,
  XStack,
} from '@onekeyhq/components';
import backgroundApiProxy from '@onekeyhq/kit/src/background/instance/backgroundApiProxy';
import { AccountSelectorProviderMirror } from '@onekeyhq/kit/src/components/AccountSelector';
import { AddressInfo } from '@onekeyhq/kit/src/components/AddressInfo';
import useAppNavigation from '@onekeyhq/kit/src/hooks/useAppNavigation';
import useFormatDate from '@onekeyhq/kit/src/hooks/useFormatDate';
import { usePromiseResult } from '@onekeyhq/kit/src/hooks/usePromiseResult';
import { convertFiat } from '@onekeyhq/kit/src/utils/fiatConvert';
import { showIntercom } from '@onekeyhq/kit/src/views/Intercom/client';
import {
  getSwapDisplayAmount,
  getSwapDisplayRate,
} from '@onekeyhq/kit/src/views/Swap/utils/swapAmountUtils';
import {
  useCurrencyPersistAtom,
  useInAppNotificationAtom,
  useSettingsPersistAtom,
} from '@onekeyhq/kit-bg/src/states/jotai/atoms';
import { SUPPORT_URL } from '@onekeyhq/shared/src/config/appConfig';
import { USD_CURRENCY_ID } from '@onekeyhq/shared/src/consts/currencyConsts';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import { defaultLogger } from '@onekeyhq/shared/src/logger/logger';
import {
  EModalSwapRoutes,
  type IModalSwapParamList,
} from '@onekeyhq/shared/src/routes/swap';
import accountUtils from '@onekeyhq/shared/src/utils/accountUtils';
import { getHistoryFeeDisplayValues } from '@onekeyhq/shared/src/utils/historyFeeUtils';
import { getSwapLiveActivityOrderKey } from '@onekeyhq/shared/src/utils/liveActivityUtils';
import { openUrlExternal } from '@onekeyhq/shared/src/utils/openUrlUtils';
import {
  buildSwapOrderLongPendingWarningPayload,
  getSwapHistoryDisplayFromAmount,
  getSwapHistoryDisplayToAmount,
  getSwapHistoryLongPendingWarningDelayMs,
  shouldShowSwapHistoryLongPendingWarning,
} from '@onekeyhq/shared/src/utils/swapHistoryUtils';
import { isXmrSwapNetwork } from '@onekeyhq/shared/src/utils/swapXmrUtils';
import tokenRebaseUtils from '@onekeyhq/shared/src/utils/tokenRebaseUtils';
import { equalTokenNoCaseSensitive } from '@onekeyhq/shared/src/utils/tokenUtils';
import { EAccountSelectorSceneName } from '@onekeyhq/shared/types';
import type { ICurrencyItem } from '@onekeyhq/shared/types/currency';
import { privateSendProvider } from '@onekeyhq/shared/types/swap/SwapProvider.constants';
import type {
  IExplorersInfo,
  ISwapTxHistory,
} from '@onekeyhq/shared/types/swap/types';
import {
  EExplorerType,
  EProtocolOfExchange,
  ESwapCleanHistorySource,
  ESwapCrossChainStatus,
  ESwapExtraStatus,
  ESwapTxHistoryStatus,
} from '@onekeyhq/shared/types/swap/types';
import { EDecodedTxDirection } from '@onekeyhq/shared/types/tx';
import type { IDecodedTxTransferInfo } from '@onekeyhq/shared/types/tx';

import { AssetItem } from '../../../AssetDetails/pages/HistoryDetails';
import {
  InfoItem,
  InfoItemGroup,
  XmrTxKeyInfoItem,
  useXmrSentTxKeys,
} from '../../../AssetDetails/pages/HistoryDetails/components/TxDetailsInfoItem';
import SwapTxHistoryViewInBrowser from '../../components/SwapHistoryTxViewInBrowser';
import { SwapOrderProgress } from '../../components/SwapOrderProgress';
import SwapRateInfoItem from '../../components/SwapRateInfoItem';
import { SwapSponsoredNetworkFee } from '../../components/SwapSponsoredNetworkFee';
import { useShouldShowSwapLocalData } from '../../hooks/useSwapLocalDataVisibility';
import { matchesPrivateSendHistoryDetail } from '../../utils/privateSendHistory';
import { getSwapTokenDisplayPrice } from '../../utils/swapDisplayFiatValue';
import {
  buildSwapHistoryOrderExplorerUrl,
  getSwapHistoryProviderOrderId,
  shortenSwapOrderId,
} from '../../utils/swapHistoryIdentity';
import { buildSwapHistoryTradeAgainParams } from '../../utils/swapHistoryTradeAgain';
import {
  type ISwapHistoryTransactionIdKind,
  type ISwapHistoryTransactionIdRow,
  getSwapHistoryTransactionIdRows,
  isSwapHistoryRefundStatus,
} from '../../utils/swapHistoryTransactionIds';
import {
  type ISwapOrderProgressStepLabel,
  getSwapOrderProgressSteps,
} from '../../utils/swapOrderProgress';
import {
  getSwapCrossChainStatusTextProps,
  getSwapHistoryStatusTextProps,
} from '../../utils/utils';
import { resetSwapHistoryRecipient } from '../../utils/waitForSwapHistoryRecipientReset';
import { useSwapHistoryTradeAgainAllowed } from '../components/SwapHistoryTradeAgainContext';

import { SwapHistoryFooter } from './SwapHistoryFooter';

import type { RouteProp } from '@react-navigation/core';

type ISwapHistoryDetailAssetItem = {
  name: string;
  symbol: string;
  icon: string;
  isNFT: boolean;
  isNative: boolean;
  price?: string;
  amount?: string;
};

type ISwapHistoryDisplayToken = {
  name?: string;
  symbol?: string;
  logoURI?: string;
  isNative?: boolean;
  price?: string;
  currency?: string;
};

type IPrivateSendDisplayPriceTarget = {
  key?: string;
  networkId?: string;
  tokenAddress?: string;
  isNative?: boolean;
};

type IPrivateSendProgressStepStatus = 'todo' | 'process' | 'done' | 'error';

const privateSendProgressStepLabels = [
  ETranslations.private_send_submitted,
  ETranslations.private_send_pending,
  ETranslations.private_send_done,
] as const;

function getPrivateSendProgressStepLabel({
  index,
  status,
}: {
  index: number;
  status: IPrivateSendProgressStepStatus;
}) {
  if (
    index === privateSendProgressStepLabels.length - 1 &&
    status === 'error'
  ) {
    return ETranslations.private_send_failed;
  }
  return (
    privateSendProgressStepLabels[index] ?? ETranslations.private_send_pending
  );
}

function getPrivateSendProgressStepStatuses({
  status,
  extraStatus,
  crossChainStatus,
}: {
  status?: ESwapTxHistoryStatus;
  extraStatus?: ESwapExtraStatus;
  crossChainStatus?: ESwapCrossChainStatus;
}): IPrivateSendProgressStepStatus[] {
  if (status === ESwapTxHistoryStatus.SUCCESS) {
    return ['done', 'done', 'done'];
  }

  if (status === ESwapTxHistoryStatus.CANCELING) {
    return ['done', 'process', 'todo'];
  }

  if (
    extraStatus === ESwapExtraStatus.HOLD ||
    crossChainStatus === ESwapCrossChainStatus.REFUNDING
  ) {
    return ['done', 'process', 'todo'];
  }

  if (
    status === ESwapTxHistoryStatus.FAILED ||
    status === ESwapTxHistoryStatus.REFUNDED ||
    status === ESwapTxHistoryStatus.EXPIRED ||
    status === ESwapTxHistoryStatus.CANCELED ||
    extraStatus === ESwapExtraStatus.EXPIRED ||
    extraStatus === ESwapExtraStatus.REFUNDED ||
    crossChainStatus === ESwapCrossChainStatus.EXPIRED ||
    crossChainStatus === ESwapCrossChainStatus.PROVIDER_ERROR ||
    crossChainStatus === ESwapCrossChainStatus.REFUNDED ||
    crossChainStatus === ESwapCrossChainStatus.REFUND_FAILED
  ) {
    return ['done', 'done', 'error'];
  }

  return ['done', 'process', 'todo'];
}

function getPrivateSendHistoryStatusTextProps({
  status,
  extraStatus,
  crossChainStatus,
}: {
  status?: ESwapTxHistoryStatus;
  extraStatus?: ESwapExtraStatus;
  crossChainStatus?: ESwapCrossChainStatus;
}) {
  if (extraStatus === ESwapExtraStatus.HOLD) {
    return getSwapHistoryStatusTextProps(
      status ?? ESwapTxHistoryStatus.PENDING,
      extraStatus,
    );
  }
  if (extraStatus === ESwapExtraStatus.EXPIRED) {
    return {
      key: ETranslations.swap_history_detail_badge_expired,
      color: '$textCritical',
    } as const;
  }
  if (extraStatus === ESwapExtraStatus.REFUNDED) {
    return {
      key: ETranslations.swap_history_detail_badge_refunded,
      color: '$textSuccess',
    } as const;
  }
  if (
    status === ESwapTxHistoryStatus.REFUNDED ||
    status === ESwapTxHistoryStatus.EXPIRED
  ) {
    return getSwapHistoryStatusTextProps(status);
  }
  if (
    crossChainStatus === ESwapCrossChainStatus.EXPIRED ||
    crossChainStatus === ESwapCrossChainStatus.PROVIDER_ERROR ||
    crossChainStatus === ESwapCrossChainStatus.REFUNDED ||
    crossChainStatus === ESwapCrossChainStatus.REFUND_FAILED ||
    crossChainStatus === ESwapCrossChainStatus.REFUNDING
  ) {
    return getSwapCrossChainStatusTextProps(crossChainStatus);
  }
  if (
    status === ESwapTxHistoryStatus.CANCELED ||
    status === ESwapTxHistoryStatus.CANCELING
  ) {
    return getSwapHistoryStatusTextProps(status);
  }
  if (status === ESwapTxHistoryStatus.SUCCESS) {
    return {
      key: ETranslations.private_send_done,
      color: '$textSuccess',
    } as const;
  }
  if (status === ESwapTxHistoryStatus.FAILED) {
    return {
      key: ETranslations.private_send_failed,
      color: '$textCritical',
    } as const;
  }
  return {
    key: ETranslations.private_send_pending,
    color: '$textCaution',
  } as const;
}

function PrivateSendProgress({
  status,
  extraStatus,
  crossChainStatus,
}: {
  status?: ESwapTxHistoryStatus;
  extraStatus?: ESwapExtraStatus;
  crossChainStatus?: ESwapCrossChainStatus;
}) {
  const intl = useIntl();
  const steps = useMemo(
    () =>
      getPrivateSendProgressStepStatuses({
        status,
        extraStatus,
        crossChainStatus,
      }).map((stepStatus, index) => ({
        status: stepStatus,
        label: intl.formatMessage({
          id: getPrivateSendProgressStepLabel({
            index,
            status: stepStatus,
          }),
        }),
      })),
    [crossChainStatus, extraStatus, intl, status],
  );

  return <SwapOrderProgress steps={steps} />;
}

const swapOrderProgressLabelKeys: Record<
  ISwapOrderProgressStepLabel,
  ETranslations
> = {
  submitted: ETranslations.private_send_submitted,
  pending: ETranslations.private_send_pending,
  fromChain: ETranslations.trade_status_from_chain,
  toChain: ETranslations.trade_status_to_chain,
  done: ETranslations.private_send_done,
  failed: ETranslations.private_send_failed,
  refund: ETranslations.refund__title,
};

const swapHistoryTransactionIdLabelKeys: Record<
  ISwapHistoryTransactionIdKind,
  ETranslations
> = {
  transaction: ETranslations.swap_history_detail_transaction_hash,
  sent: ETranslations.transaction_sent_transaction_id,
  received: ETranslations.transaction_received_transaction_id,
  source: ETranslations.transaction_source_chain_transaction_id,
  target: ETranslations.transaction_target_chain_transaction_id,
  refund: ETranslations.transaction_refund_transaction_id,
};

function SwapHistoryOrderProgress({
  status,
  crossChainStatus,
}: {
  status?: ESwapTxHistoryStatus;
  crossChainStatus?: ESwapCrossChainStatus;
}) {
  const intl = useIntl();
  const steps = useMemo(
    () =>
      getSwapOrderProgressSteps({ status, crossChainStatus }).map((step) => ({
        status: step.status,
        label: intl.formatMessage({
          id: swapOrderProgressLabelKeys[step.label],
        }),
      })),
    [crossChainStatus, intl, status],
  );

  return <SwapOrderProgress steps={steps} />;
}

function isPrivateSendSwapTxHistory(item?: ISwapTxHistory) {
  return (
    item?.protocol === EProtocolOfExchange.PRIVATE_SEND ||
    item?.swapInfo?.provider?.provider === privateSendProvider
  );
}

type IPrivateSendHistoryCtx = {
  privateSendDisplayTransfers?: unknown;
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

function isPrivateSendDisplayTransfer(
  value: unknown,
): value is IDecodedTxTransferInfo {
  return (
    isRecord(value) &&
    typeof value.amount === 'string' &&
    typeof value.symbol === 'string'
  );
}

function getPrivateSendDisplayTransfers(item?: ISwapTxHistory) {
  const transfers = (item?.ctx as IPrivateSendHistoryCtx | undefined)
    ?.privateSendDisplayTransfers;
  return Array.isArray(transfers)
    ? transfers.filter(isPrivateSendDisplayTransfer)
    : [];
}

function preservePrivateSendRouteDisplayTransfers({
  item,
  routeItem,
}: {
  item: ISwapTxHistory;
  routeItem?: ISwapTxHistory;
}) {
  if (
    !routeItem ||
    !isPrivateSendSwapTxHistory(item) ||
    !isPrivateSendSwapTxHistory(routeItem)
  ) {
    return item;
  }

  if (getPrivateSendDisplayTransfers(item).length) {
    return item;
  }

  const routeDisplayTransfers = getPrivateSendDisplayTransfers(routeItem);
  if (!routeDisplayTransfers.length) {
    return item;
  }

  return {
    ...item,
    ctx: {
      ...(isRecord(item.ctx) ? item.ctx : {}),
      privateSendDisplayTransfers: routeDisplayTransfers,
    },
  };
}

function normalizeTokenAddress(address?: string) {
  const normalized = address?.trim();
  return normalized ? normalized.toLowerCase() : '';
}

function isBasePrivateSendTransfer({
  transfer,
  txHistory,
}: {
  transfer: IDecodedTxTransferInfo;
  txHistory?: ISwapTxHistory;
}) {
  const fromToken = txHistory?.baseInfo.fromToken;
  if (!fromToken) {
    return false;
  }
  if (transfer.networkId && transfer.networkId !== fromToken.networkId) {
    return false;
  }

  const transferTokenAddress = normalizeTokenAddress(transfer.tokenIdOnNetwork);
  const fromTokenAddress = normalizeTokenAddress(fromToken.contractAddress);
  if (transferTokenAddress && fromTokenAddress) {
    return transferTokenAddress === fromTokenAddress;
  }

  return Boolean(
    (transfer.isNative || !transferTokenAddress) &&
    (fromToken.isNative || !fromTokenAddress),
  );
}

function getPositiveTokenPrice(value?: number | string) {
  if (value === undefined || value === null) {
    return undefined;
  }

  const valueBN = new BigNumber(value);
  if (valueBN.isNaN() || !valueBN.isGreaterThan(0)) {
    return undefined;
  }

  return valueBN.toFixed();
}

function getPrivateSendDisplayPriceKey({
  networkId,
  tokenAddress,
  isNative,
}: {
  networkId?: string;
  tokenAddress?: string;
  isNative?: boolean;
}) {
  if (!networkId) {
    return undefined;
  }
  if (isNative) {
    return `${networkId}:native`;
  }
  if (!tokenAddress) {
    return undefined;
  }
  return `${networkId}:${tokenAddress.toLowerCase()}`;
}

function getPrivateSendBaseTokenPriceKey(item?: ISwapTxHistory) {
  return getPrivateSendDisplayPriceKey({
    networkId:
      item?.baseInfo.fromToken.networkId ??
      item?.baseInfo.fromNetwork?.networkId ??
      item?.accountInfo.sender.networkId,
    tokenAddress: item?.baseInfo.fromToken.contractAddress,
    isNative: item?.baseInfo.fromToken.isNative,
  });
}

function getPrivateSendNetworkNativePriceKey(item?: ISwapTxHistory) {
  return getPrivateSendDisplayPriceKey({
    networkId:
      item?.baseInfo.fromNetwork?.networkId ??
      item?.accountInfo.sender.networkId,
    isNative: true,
  });
}

function getPrivateSendTransferPriceKey({
  transfer,
  item,
}: {
  transfer: IDecodedTxTransferInfo;
  item?: ISwapTxHistory;
}) {
  const isBaseToken = isBasePrivateSendTransfer({
    transfer,
    txHistory: item,
  });
  return getPrivateSendDisplayPriceKey({
    networkId:
      transfer.networkId ??
      item?.baseInfo.fromNetwork?.networkId ??
      item?.accountInfo.sender.networkId,
    tokenAddress:
      transfer.tokenIdOnNetwork ||
      (isBaseToken ? item?.baseInfo.fromToken.contractAddress : undefined),
    isNative:
      transfer.isNative || (isBaseToken && item?.baseInfo.fromToken.isNative),
  });
}

function convertPrivateSendTokenDisplayPrice({
  price,
  sourceCurrency,
  targetCurrency,
  currencyMap,
}: {
  price?: number | string;
  sourceCurrency?: string;
  targetCurrency: string;
  currencyMap: Record<string, ICurrencyItem>;
}) {
  const validPrice = getPositiveTokenPrice(price);
  if (!validPrice) {
    return undefined;
  }

  const resolvedSourceCurrency = sourceCurrency || USD_CURRENCY_ID;
  if (
    resolvedSourceCurrency !== targetCurrency &&
    (!currencyMap[resolvedSourceCurrency] || !currencyMap[targetCurrency])
  ) {
    return undefined;
  }

  return convertFiat({
    value: validPrice,
    sourceCurrency: resolvedSourceCurrency,
    targetCurrency,
    currencyMap,
  });
}

function getSwapHistoryCurrencyIdFromSymbol({
  currencyMap,
  currencySymbol,
}: {
  currencyMap: Record<string, ICurrencyItem>;
  currencySymbol?: string;
}) {
  if (!currencySymbol) {
    return undefined;
  }

  const matchedCurrency = Object.values(currencyMap).find(
    (item) => item.id === currencySymbol || item.unit === currencySymbol,
  );
  return matchedCurrency?.id;
}

function getSwapHistorySourceCurrencyId({
  currencyMap,
  fallbackCurrencyId,
  item,
}: {
  currencyMap: Record<string, ICurrencyItem>;
  fallbackCurrencyId: string;
  item?: ISwapTxHistory;
}) {
  return (
    item?.currencyId ??
    getSwapHistoryCurrencyIdFromSymbol({
      currencyMap,
      currencySymbol: item?.currency,
    }) ??
    fallbackCurrencyId
  );
}

function convertSwapHistoryFiatValue({
  currencyMap,
  sourceCurrency,
  targetCurrency,
  value,
}: {
  currencyMap: Record<string, ICurrencyItem>;
  sourceCurrency?: string;
  targetCurrency: string;
  value?: BigNumber.Value;
}) {
  const valueBN = new BigNumber(value ?? '');
  if (!valueBN.isFinite()) {
    return undefined;
  }

  return convertFiat({
    value: valueBN.toFixed(),
    sourceCurrency: sourceCurrency ?? targetCurrency,
    targetCurrency,
    currencyMap,
  });
}

function buildSwapHistoryAsset({
  currencyMap,
  sourceCurrency,
  targetCurrency,
  token,
}: {
  currencyMap: Record<string, ICurrencyItem>;
  sourceCurrency?: string;
  targetCurrency: string;
  token?: ISwapHistoryDisplayToken;
}): ISwapHistoryDetailAssetItem {
  return {
    name: token?.name ?? '',
    symbol: token?.symbol ?? '',
    icon: token?.logoURI ?? '',
    isNFT: false,
    isNative: !!token?.isNative,
    price: getSwapTokenDisplayPrice({
      currencyMap,
      sourceCurrency,
      targetCurrency,
      token,
    }),
  };
}

async function fetchPrivateSendTokenDisplayPriceMap({
  item,
  targetCurrency,
  currencyMap,
}: {
  item: ISwapTxHistory;
  targetCurrency: string;
  currencyMap: Record<string, ICurrencyItem>;
}) {
  const accountId = item.accountInfo.sender.accountId;
  if (!accountId) {
    return {};
  }

  const displayTransfers = getPrivateSendDisplayTransfers(item);
  const displayTargets: IPrivateSendDisplayPriceTarget[] =
    displayTransfers.length
      ? displayTransfers.map((transfer) => {
          const isBaseToken = isBasePrivateSendTransfer({
            transfer,
            txHistory: item,
          });
          return {
            key: getPrivateSendTransferPriceKey({ transfer, item }),
            networkId:
              transfer.networkId ??
              item.baseInfo.fromNetwork?.networkId ??
              item.accountInfo.sender.networkId,
            tokenAddress:
              transfer.tokenIdOnNetwork ||
              (isBaseToken
                ? item.baseInfo.fromToken.contractAddress
                : undefined),
            isNative:
              transfer.isNative ||
              (isBaseToken && item.baseInfo.fromToken.isNative),
          };
        })
      : [
          {
            key: getPrivateSendBaseTokenPriceKey(item),
            networkId:
              item.baseInfo.fromToken.networkId ??
              item.baseInfo.fromNetwork?.networkId ??
              item.accountInfo.sender.networkId,
            tokenAddress: item.baseInfo.fromToken.contractAddress,
            isNative: item.baseInfo.fromToken.isNative,
          },
        ];
  const nativePriceKey = getPrivateSendNetworkNativePriceKey(item);
  const nativeNetworkId =
    item.baseInfo.fromNetwork?.networkId ?? item.accountInfo.sender.networkId;
  const targets =
    nativePriceKey && nativeNetworkId
      ? [
          ...displayTargets,
          {
            key: nativePriceKey,
            networkId: nativeNetworkId,
            isNative: true,
          },
        ]
      : displayTargets;

  const priceMap: Record<string, string> = {};
  const targetsByNetwork = new Map<
    string,
    { key: string; tokenAddress?: string; isNative?: boolean }[]
  >();

  for (const target of targets) {
    if (target.key && target.networkId) {
      const list = targetsByNetwork.get(target.networkId) ?? [];
      list.push({
        key: target.key,
        tokenAddress: target.tokenAddress,
        isNative: target.isNative,
      });
      targetsByNetwork.set(target.networkId, list);
    }
  }

  await Promise.all(
    [...targetsByNetwork.entries()].map(async ([networkId, networkTargets]) => {
      const resolvedTargets = await Promise.all(
        networkTargets.map(async (target) => {
          let tokenAddress = target.tokenAddress;
          if (target.isNative || !tokenAddress) {
            tokenAddress =
              await backgroundApiProxy.serviceToken.getNativeTokenAddress({
                networkId,
              });
          }
          return target.isNative || tokenAddress
            ? { ...target, tokenAddress: tokenAddress ?? '' }
            : undefined;
        }),
      );
      const validTargets = resolvedTargets.filter(
        (
          target,
        ): target is {
          key: string;
          tokenAddress: string;
          isNative?: boolean;
        } => !!target && (target.isNative || !!target.tokenAddress),
      );
      if (!validTargets.length) {
        return;
      }

      const uniqueTokenAddresses = [
        ...new Set(validTargets.map((target) => target.tokenAddress)),
      ];
      const tokenDetails =
        await backgroundApiProxy.serviceToken.fetchTokensDetails({
          accountId,
          networkId,
          contractList: uniqueTokenAddresses,
        });

      const tokenDetailsByAddress = new Map<
        string,
        (typeof tokenDetails)[number]
      >();
      tokenDetails.forEach((tokenDetail) => {
        const address = tokenDetail.info.address;
        if (address) {
          tokenDetailsByAddress.set(address.toLowerCase(), tokenDetail);
        }
      });

      uniqueTokenAddresses.forEach((tokenAddress, index) => {
        const tokenAddressKey = tokenAddress.toLowerCase();
        const tokenDetail =
          tokenDetailsByAddress.get(tokenAddressKey) ?? tokenDetails[index];
        const price = convertPrivateSendTokenDisplayPrice({
          price: tokenDetail?.price,
          sourceCurrency: tokenDetail?.currency ?? USD_CURRENCY_ID,
          targetCurrency,
          currencyMap,
        });
        if (!price) {
          return;
        }
        validTargets
          .filter(
            (target) => target.tokenAddress.toLowerCase() === tokenAddressKey,
          )
          .forEach((target) => {
            priceMap[target.key] = price;
          });
      });
    }),
  );

  return priceMap;
}

const SwapHistoryDetailModal = () => {
  const navigation =
    useAppNavigation<IPageNavigationProp<IModalSwapParamList>>();
  const routeNavigation = useNavigation();
  const route =
    useRoute<
      RouteProp<IModalSwapParamList, EModalSwapRoutes.SwapHistoryDetail>
    >();
  const intl = useIntl();
  const { txHistoryOrderId, txHistoryList, liveActivityOrderKey } =
    route.params ?? {};
  const routePrivateSend = txHistoryList?.find(
    (item) =>
      item.swapInfo.orderId === txHistoryOrderId &&
      isPrivateSendSwapTxHistory(item),
  );
  const matchesOrder = useCallback(
    (item: ISwapTxHistory) => {
      if (liveActivityOrderKey) {
        return getSwapLiveActivityOrderKey(item) === liveActivityOrderKey;
      }
      if (item.swapInfo.orderId !== txHistoryOrderId) return false;
      if (!routePrivateSend || item === routePrivateSend) return true;
      return matchesPrivateSendHistoryDetail(item, routePrivateSend);
    },
    [liveActivityOrderKey, routePrivateSend, txHistoryOrderId],
  );
  const findOrder = useCallback(
    (items?: ISwapTxHistory[]) => {
      if (!routePrivateSend || liveActivityOrderKey) {
        return items?.find(matchesOrder);
      }
      const matches = items?.filter(matchesOrder);
      if (matches?.length === 1) return matches[0];
      return matches?.find(
        (item) => item.txInfo.txId === routePrivateSend.txInfo.txId,
      );
    },
    [liveActivityOrderKey, matchesOrder, routePrivateSend],
  );
  const [txHistoryListState, setTxHistoryListState] = useState(txHistoryList);
  const [{ swapHistoryPendingList }] = useInAppNotificationAtom();
  const [{ currencyMap }] = useCurrencyPersistAtom();
  const shouldShowSwapLocalData = useShouldShowSwapLocalData();
  const { result: swapTxHistoryList } = usePromiseResult(
    async () => {
      if (!shouldShowSwapLocalData) {
        return [];
      }
      const histories =
        await backgroundApiProxy.serviceSwap.fetchSwapHistoryListFromSimple();
      return histories;
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [swapHistoryPendingList, shouldShowSwapLocalData],
  );
  const [settingsPersistAtom] = useSettingsPersistAtom();
  const { formatDate } = useFormatDate();
  const longPendingWarningLoggedKeysRef = useRef(new Set<string>());
  const tradeAgainNavigationPendingRef = useRef(false);
  const cancelTradeAgainResetRef = useRef<() => void>(undefined);
  useEffect(() => {
    const unsubscribe = routeNavigation.addListener('blur', () => {
      cancelTradeAgainResetRef.current?.();
    });
    return () => {
      unsubscribe();
      cancelTradeAgainResetRef.current?.();
    };
  }, [routeNavigation]);
  useEffect(() => {
    if (!shouldShowSwapLocalData) {
      if (txHistoryListState?.length) {
        setTxHistoryListState([]);
      }
      return;
    }
    if (!swapTxHistoryList?.length) return;
    const routeTxHistory = findOrder(txHistoryList);
    const storedTxHistory = findOrder(swapTxHistoryList);
    if ((txHistoryOrderId || liveActivityOrderKey) && !storedTxHistory) {
      return;
    }
    const shouldPreserveRoutePayment =
      routeTxHistory &&
      isPrivateSendSwapTxHistory(routeTxHistory) &&
      routeTxHistory.txInfo.txId === storedTxHistory?.txInfo.txId;
    const nextTxHistoryList = shouldPreserveRoutePayment
      ? swapTxHistoryList.map((item) => {
          if (item !== storedTxHistory) return item;
          const shouldKeepRouteStatus =
            routeTxHistory.status !== ESwapTxHistoryStatus.PENDING &&
            (item.status === ESwapTxHistoryStatus.PENDING ||
              item.status === ESwapTxHistoryStatus.CANCELING ||
              (routeTxHistory.date.updated ??
                routeTxHistory.date.created ??
                0) > (item.date.updated ?? item.date.created ?? 0));
          return preservePrivateSendRouteDisplayTransfers({
            item: shouldKeepRouteStatus ? routeTxHistory : item,
            routeItem: routeTxHistory,
          });
        })
      : swapTxHistoryList;
    if (
      JSON.stringify(nextTxHistoryList) !== JSON.stringify(txHistoryListState)
    ) {
      setTxHistoryListState(nextTxHistoryList);
    }
  }, [
    shouldShowSwapLocalData,
    swapTxHistoryList,
    txHistoryList,
    txHistoryListState,
    txHistoryOrderId,
    liveActivityOrderKey,
    findOrder,
  ]);
  const txHistory = useMemo(
    () => (shouldShowSwapLocalData ? findOrder(txHistoryListState) : undefined),
    [shouldShowSwapLocalData, txHistoryListState, findOrder],
  );
  const transactionIdRows = useMemo(
    () => (txHistory ? getSwapHistoryTransactionIdRows(txHistory) : []),
    [txHistory],
  );
  const hasProviderExplorer = Boolean(
    (txHistory?.swapInfo.socketBridgeScanUrl && txHistory.txInfo.txId) ||
    txHistory?.swapInfo.chainFlipExplorerUrl,
  );
  const shouldShowStatusExplorer =
    hasProviderExplorer ||
    (transactionIdRows.length === 1 && !transactionIdRows[0].showExplorer);
  const [longPendingWarningNow, setLongPendingWarningNow] = useState(() =>
    Date.now(),
  );
  const shouldShowLongPendingWarning = useMemo(
    () =>
      shouldShowSwapHistoryLongPendingWarning({
        item: txHistory,
        now: longPendingWarningNow,
      }),
    [longPendingWarningNow, txHistory],
  );
  useEffect(() => {
    const now = Date.now();
    const delayMs = getSwapHistoryLongPendingWarningDelayMs({
      item: txHistory,
      now,
    });
    if (delayMs === undefined) {
      return undefined;
    }
    setLongPendingWarningNow(now);
    if (delayMs === 0) {
      return undefined;
    }
    const timer = setTimeout(() => {
      setLongPendingWarningNow(Date.now());
    }, delayMs);
    return () => clearTimeout(timer);
  }, [txHistory]);
  useEffect(() => {
    if (!shouldShowLongPendingWarning || !txHistory) {
      return;
    }
    const payload = buildSwapOrderLongPendingWarningPayload({
      item: txHistory,
      now: longPendingWarningNow,
    });
    if (!payload) {
      return;
    }
    if (longPendingWarningLoggedKeysRef.current.has(payload.orderId)) {
      return;
    }
    longPendingWarningLoggedKeysRef.current.add(payload.orderId);
    defaultLogger.swap.swapOrderLongPendingWarning.swapOrderLongPendingWarning(
      payload,
    );
  }, [longPendingWarningNow, shouldShowLongPendingWarning, txHistory]);
  const isPrivateSendHistory = useMemo(
    () => isPrivateSendSwapTxHistory(txHistory),
    [txHistory],
  );
  const displayCurrencyId = settingsPersistAtom.currencyInfo.id;
  const currentCurrencySymbol = settingsPersistAtom.currencyInfo.symbol;
  const displayCurrencySymbol = currentCurrencySymbol;
  const historySourceCurrencyId = useMemo(
    () =>
      getSwapHistorySourceCurrencyId({
        currencyMap,
        fallbackCurrencyId: displayCurrencyId,
        item: txHistory,
      }),
    [currencyMap, displayCurrencyId, txHistory],
  );
  const { result: privateSendTokenDisplayPriceMap } =
    usePromiseResult(async () => {
      if (!txHistory || !isPrivateSendHistory) {
        return undefined;
      }
      return fetchPrivateSendTokenDisplayPriceMap({
        item: txHistory,
        targetCurrency: displayCurrencyId,
        currencyMap,
      });
    }, [currencyMap, displayCurrencyId, isPrivateSendHistory, txHistory]);
  const providerOrderId = txHistory
    ? getSwapHistoryProviderOrderId(txHistory)
    : undefined;
  const hasXmrSwapOrder =
    isXmrSwapNetwork(txHistory?.baseInfo.fromToken.networkId) ||
    isXmrSwapNetwork(txHistory?.baseInfo.toToken.networkId);
  const xmrPaymentNetworkId =
    txHistory?.accountInfo?.sender?.networkId ??
    txHistory?.baseInfo.fromNetwork?.networkId ??
    txHistory?.baseInfo.fromToken.networkId;
  const xmrTxKeys = useXmrSentTxKeys({
    enabled: isXmrSwapNetwork(xmrPaymentNetworkId),
    networkId: xmrPaymentNetworkId,
    accountId: txHistory?.accountInfo?.sender?.accountId,
    txid: txHistory?.txInfo.txId,
    fallbackTxid: txHistory?.swapOrderHash?.fromTxHash,
  });
  const shouldRenderOrderId =
    !!providerOrderId &&
    (hasXmrSwapOrder || !!txHistory?.swapInfo.orderSupportUrl) &&
    !isPrivateSendHistory;
  const providerOrderExplorerUrl = buildSwapHistoryOrderExplorerUrl({
    orderSupportUrl: txHistory?.swapInfo.orderSupportUrl,
    orderId: providerOrderId,
  });

  const onViewInBrowser = useCallback((url: string) => {
    openUrlExternal(url);
  }, []);

  const renderSwapAssetsChange = useCallback(() => {
    const fromAsset = buildSwapHistoryAsset({
      currencyMap,
      sourceCurrency: historySourceCurrencyId,
      targetCurrency: displayCurrencyId,
      token: txHistory?.baseInfo.fromToken,
    });

    const toAsset = buildSwapHistoryAsset({
      currencyMap,
      sourceCurrency: historySourceCurrencyId,
      targetCurrency: displayCurrencyId,
      token: txHistory?.baseInfo.toToken,
    });
    let fromTokenAmount = txHistory?.baseInfo.fromAmount;
    let otherAsset: ISwapHistoryDetailAssetItem[] = [];
    if (txHistory?.swapInfo.otherFeeInfos?.length) {
      txHistory?.swapInfo.otherFeeInfos.forEach((item) => {
        const otherFeeTokenSameFromToken = equalTokenNoCaseSensitive({
          token1: item.token,
          token2: txHistory?.baseInfo.fromToken,
        });
        if (otherFeeTokenSameFromToken) {
          fromTokenAmount = new BigNumber(fromTokenAmount ?? 0)
            .plus(item.amount ?? 0)
            .toFixed();
        } else {
          otherAsset = [
            ...otherAsset,
            {
              ...buildSwapHistoryAsset({
                currencyMap,
                sourceCurrency: historySourceCurrencyId,
                targetCurrency: displayCurrencyId,
                token: item.token,
              }),
              amount: item.amount
                ? (getSwapDisplayAmount(
                    item.amount,
                    item.token.balanceMultiplier,
                  ) ?? '')
                : item.amount,
            },
          ];
        }
      });
    }
    if (isPrivateSendHistory) {
      const privateSendDisplayTransfers =
        getPrivateSendDisplayTransfers(txHistory);
      if (privateSendDisplayTransfers.length) {
        return (
          <>
            {privateSendDisplayTransfers.map((transfer, index) => {
              const isBaseToken = isBasePrivateSendTransfer({
                transfer,
                txHistory,
              });
              const displayPriceKey = getPrivateSendTransferPriceKey({
                transfer,
                item: txHistory,
              });
              const displayPrice = displayPriceKey
                ? privateSendTokenDisplayPriceMap?.[displayPriceKey]
                : undefined;
              const asset = {
                name:
                  transfer.name ||
                  (isBaseToken
                    ? (txHistory?.baseInfo.fromToken.name ?? '')
                    : ''),
                symbol:
                  transfer.symbol ||
                  (isBaseToken
                    ? (txHistory?.baseInfo.fromToken.symbol ?? '')
                    : ''),
                icon:
                  transfer.icon ||
                  (isBaseToken
                    ? (txHistory?.baseInfo.fromToken.logoURI ?? '')
                    : ''),
                isNFT: transfer.isNFT,
                isNative: transfer.isNative,
                price: displayPrice,
              };

              return (
                <AssetItem
                  key={`${transfer.tokenIdOnNetwork || transfer.symbol}-${
                    transfer.amount
                  }-${index}`}
                  index={index}
                  direction={EDecodedTxDirection.OUT}
                  asset={asset}
                  isAllNetworks
                  amount={transfer.amount}
                  networkIcon={txHistory?.baseInfo.fromNetwork?.logoURI ?? ''}
                  currencySymbol={displayCurrencySymbol}
                  networkId={
                    transfer.networkId ??
                    txHistory?.baseInfo.fromNetwork?.networkId
                  }
                />
              );
            })}
          </>
        );
      }
      const baseTokenPriceKey = getPrivateSendBaseTokenPriceKey(txHistory);
      const privateSendFromAsset: ISwapHistoryDetailAssetItem = {
        ...fromAsset,
        price: baseTokenPriceKey
          ? privateSendTokenDisplayPriceMap?.[baseTokenPriceKey]
          : undefined,
      };
      return (
        <AssetItem
          index={0}
          direction={EDecodedTxDirection.OUT}
          asset={privateSendFromAsset}
          isAllNetworks
          amount={fromTokenAmount ?? '0'}
          networkIcon={txHistory?.baseInfo.fromNetwork?.logoURI ?? ''}
          currencySymbol={displayCurrencySymbol}
        />
      );
    }
    return (
      <>
        <AssetItem
          index={0}
          direction={EDecodedTxDirection.IN}
          asset={toAsset}
          isAllNetworks
          amount={txHistory ? getSwapHistoryDisplayToAmount(txHistory) : '0'}
          networkIcon={txHistory?.baseInfo.toNetwork?.logoURI ?? ''}
          currencySymbol={displayCurrencySymbol}
        />
        <AssetItem
          index={1}
          direction={EDecodedTxDirection.OUT}
          asset={fromAsset}
          isAllNetworks
          amount={
            txHistory
              ? getSwapHistoryDisplayFromAmount(txHistory, fromTokenAmount)
              : '0'
          }
          networkIcon={txHistory?.baseInfo.fromNetwork?.logoURI ?? ''}
          currencySymbol={displayCurrencySymbol}
        />
        {otherAsset.map((item, index) => (
          <AssetItem
            key={index}
            index={index + 2}
            direction={EDecodedTxDirection.OUT}
            asset={item}
            isAllNetworks
            amount={item.amount ?? '0'}
            networkIcon={txHistory?.baseInfo.fromNetwork?.logoURI ?? ''}
            currencySymbol={displayCurrencySymbol}
          />
        ))}
      </>
    );
  }, [
    currencyMap,
    displayCurrencyId,
    displayCurrencySymbol,
    historySourceCurrencyId,
    isPrivateSendHistory,
    privateSendTokenDisplayPriceMap,
    txHistory,
  ]);

  const fromTxExplorer = useCallback(
    async (txId?: string) => {
      const logo = txHistory?.baseInfo.fromNetwork?.logoURI;
      const realTxId = txId ?? txHistory?.txInfo.txId;
      let url = '';
      if (txHistory?.baseInfo.fromNetwork?.networkId && realTxId) {
        url = await backgroundApiProxy.serviceExplorer.buildExplorerUrl({
          networkId: txHistory.baseInfo.fromNetwork?.networkId,
          type: 'transaction',
          param: realTxId,
        });
      }
      return {
        name: txHistory?.baseInfo.fromNetwork?.name ?? '-',
        url,
        logo,
        status: txHistory?.status ?? ESwapTxHistoryStatus.PENDING,
        type: EExplorerType.FROM,
      } as IExplorersInfo;
    },
    [
      txHistory?.baseInfo.fromNetwork?.logoURI,
      txHistory?.baseInfo.fromNetwork?.name,
      txHistory?.baseInfo.fromNetwork?.networkId,
      txHistory?.status,
      txHistory?.txInfo.txId,
    ],
  );
  const toTxExplorer = useCallback(
    async (txId?: string) => {
      const logo = txHistory?.baseInfo.toNetwork?.logoURI;
      const realTxId = txId ?? txHistory?.txInfo.receiverTransactionId;
      let url = '';
      if (
        realTxId &&
        txHistory?.baseInfo.toNetwork?.networkId &&
        txHistory?.status === ESwapTxHistoryStatus.SUCCESS
      ) {
        url = await backgroundApiProxy.serviceExplorer.buildExplorerUrl({
          networkId: txHistory?.baseInfo.toNetwork?.networkId,
          type: 'transaction',
          param: realTxId,
        });
      }
      return {
        name: txHistory?.baseInfo.toNetwork?.name ?? '-',
        url,
        logo,
        status: txHistory?.status ?? ESwapTxHistoryStatus.PENDING,
        type: EExplorerType.TO,
      } as IExplorersInfo;
    },
    [
      txHistory?.baseInfo.toNetwork?.logoURI,
      txHistory?.baseInfo.toNetwork?.name,
      txHistory?.baseInfo.toNetwork?.networkId,
      txHistory?.status,
      txHistory?.txInfo.receiverTransactionId,
    ],
  );

  const viewTransactionIdInBrowser = useCallback(
    async (row: ISwapHistoryTransactionIdRow) => {
      if (!row.networkId || !row.transactionId) {
        return;
      }
      const url = await backgroundApiProxy.serviceExplorer.buildExplorerUrl({
        networkId: row.networkId,
        type: 'transaction',
        param: row.transactionId,
      });
      if (url) {
        onViewInBrowser(url);
      }
    },
    [onViewInBrowser],
  );

  const renderSwapTransactionIdRows = useCallback(
    () =>
      transactionIdRows.map((row) => (
        <InfoItem
          key={row.kind}
          testID={`swap-history-${row.kind}-transaction-id`}
          label={intl.formatMessage({
            id: swapHistoryTransactionIdLabelKeys[row.kind],
          })}
          renderContent={
            row.showPendingNote
              ? intl.formatMessage({
                  id: ETranslations.transaction_funds_arrival_note,
                })
              : row.transactionId
          }
          showCopy={Boolean(row.transactionId)}
          openWithUrl={
            row.showExplorer && row.networkId && row.transactionId
              ? () => {
                  void viewTransactionIdInBrowser(row);
                }
              : undefined
          }
        />
      )),
    [intl, transactionIdRows, viewTransactionIdInBrowser],
  );

  const renderSwapOrderStatus = useCallback(() => {
    const { crossChainStatus, extraStatus, status } = txHistory ?? {};
    if (isPrivateSendHistory) {
      const statusTextProps = getPrivateSendHistoryStatusTextProps({
        crossChainStatus,
        extraStatus,
        status,
      });
      return (
        <XStack gap="$2" alignItems="center">
          <SizableText size={16} color={statusTextProps.color}>
            {intl.formatMessage({ id: statusTextProps.key })}
          </SizableText>
          {shouldShowStatusExplorer && txHistory?.txInfo.txId ? (
            <SwapTxHistoryViewInBrowser
              item={txHistory}
              onViewInBrowser={onViewInBrowser}
              fromTxExplorer={fromTxExplorer}
              toTxExplorer={toTxExplorer}
            />
          ) : null}
        </XStack>
      );
    }
    const { key, color } = getSwapHistoryStatusTextProps(
      status ?? ESwapTxHistoryStatus.PENDING,
      txHistory?.extraStatus,
    );
    return (
      <XStack gap="$2" alignItems="center">
        <SizableText size={16} color={color}>
          {intl.formatMessage({ id: key })}
        </SizableText>
        {shouldShowStatusExplorer && txHistory?.txInfo.txId ? (
          <SwapTxHistoryViewInBrowser
            item={txHistory}
            onViewInBrowser={onViewInBrowser}
            fromTxExplorer={fromTxExplorer}
            toTxExplorer={toTxExplorer}
          />
        ) : null}
      </XStack>
    );
  }, [
    fromTxExplorer,
    intl,
    isPrivateSendHistory,
    onViewInBrowser,
    shouldShowStatusExplorer,
    toTxExplorer,
    txHistory,
  ]);

  const renderSwapCrossChainStatus = useCallback(() => {
    const { crossChainStatus } = txHistory ?? {};
    const { key, color } = getSwapCrossChainStatusTextProps(
      crossChainStatus ?? ESwapCrossChainStatus.FROM_PENDING,
    );
    return (
      <XStack gap="$2" alignItems="center">
        <SizableText size={16} color={color}>
          {intl.formatMessage({ id: key })}
        </SizableText>
        {isSwapHistoryRefundStatus(txHistory) &&
        txHistory?.swapOrderHash?.refundHash &&
        !transactionIdRows.some((row) => row.kind === 'refund') ? (
          <XStack
            onPress={async () => {
              const explorerInfo = await fromTxExplorer(
                txHistory?.swapOrderHash?.refundHash,
              );
              if (explorerInfo.url) {
                onViewInBrowser(explorerInfo.url);
              }
            }}
            cursor="pointer"
            alignItems="center"
            justifyContent="center"
          >
            <Icon
              name="OpenOutline"
              size="$4.5"
              flex={1}
              alignSelf="center"
              color="$iconSubdued"
            />
          </XStack>
        ) : null}
      </XStack>
    );
  }, [fromTxExplorer, intl, onViewInBrowser, transactionIdRows, txHistory]);
  const renderSwapDate = useCallback(() => {
    const { created } = txHistory?.date ?? {};
    const dateObj = new Date(created ?? 0);
    const dateStr = formatDate(dateObj);
    return (
      <SizableText size={14} color="$textSubdued">
        {dateStr}
      </SizableText>
    );
  }, [formatDate, txHistory?.date]);

  const renderSwapLongPendingWarning = useCallback(() => {
    if (!shouldShowLongPendingWarning) {
      return null;
    }
    return (
      <Stack flex={1} flexBasis="100%" p="$2.5">
        <Notice
          type="warning"
          title={intl.formatMessage({
            id: ETranslations.trade_taking_longer_than_usual,
          })}
        />
      </Stack>
    );
  }, [intl, shouldShowLongPendingWarning]);

  const renderSwapProvider = useCallback(
    () => (
      <XStack alignItems="center" gap="$1">
        {txHistory?.swapInfo.provider.providerLogo ? (
          <Stack position="relative" w="$5" h="$5">
            <Image
              source={{ uri: txHistory.swapInfo.provider.providerLogo }}
              w="$5"
              h="$5"
              borderRadius="$1"
            />
            <Stack
              position="absolute"
              top={0}
              left={0}
              right={0}
              bottom={0}
              borderRadius="$1"
              borderWidth="$px"
              borderColor="$borderSubdued"
              pointerEvents="none"
            />
          </Stack>
        ) : null}
        <SizableText size="$bodyLg" color="$textSubdued">
          {txHistory?.swapInfo.provider.providerName ?? ''}
        </SizableText>
      </XStack>
    ),
    [
      txHistory?.swapInfo.provider.providerLogo,
      txHistory?.swapInfo.provider.providerName,
    ],
  );

  const renderNetworkFee = useCallback(() => {
    const { gasFeeFiatValue, gasFeeInNative } = txHistory?.txInfo ?? {};
    // `isFreeNetworkFee` is persisted from the build-tx pre-check, but
    // external-wallet accounts always pay the fee charged by the connected
    // wallet, so the sponsored badge would be wrong for them — fall through
    // to the real recorded fee instead (OK-61254).
    const senderAccountId = txHistory?.accountInfo?.sender?.accountId;
    const isExternalAccount = senderAccountId
      ? accountUtils.isExternalAccount({ accountId: senderAccountId })
      : false;
    const isSponsored =
      txHistory?.swapInfo?.isFreeNetworkFee === true && !isExternalAccount;
    const gasFeeInNativeBN = new BigNumber(gasFeeInNative ?? '');
    const isRefunded = gasFeeInNativeBN.isFinite() && gasFeeInNativeBN.lt(0);
    if (isSponsored && !isRefunded) {
      return <SwapSponsoredNetworkFee />;
    }
    if (gasFeeInNativeBN.isNaN() || !gasFeeInNativeBN.isFinite()) {
      return (
        <SizableText size="$bodyMd" color="$textSubdued">
          --
        </SizableText>
      );
    }
    const nativePriceKey = getPrivateSendNetworkNativePriceKey(txHistory);
    let privateSendGasFeeFiatValue: string | undefined;
    if (isPrivateSendHistory && nativePriceKey) {
      const nativeTokenPrice =
        privateSendTokenDisplayPriceMap?.[nativePriceKey];
      if (nativeTokenPrice) {
        privateSendGasFeeFiatValue = gasFeeInNativeBN
          .times(nativeTokenPrice)
          .toFixed();
      }
    }
    const finalGasFeeFiatValue = isPrivateSendHistory
      ? privateSendGasFeeFiatValue
      : convertSwapHistoryFiatValue({
          currencyMap,
          sourceCurrency: historySourceCurrencyId,
          targetCurrency: displayCurrencyId,
          value: gasFeeFiatValue,
        });
    const gasFeeDisplayValues = getHistoryFeeDisplayValues({
      gasFee: gasFeeInNativeBN.toFixed(),
      gasFeeFiatValue: finalGasFeeFiatValue,
    });
    const gasFeeTextColor = gasFeeDisplayValues.isRefunded
      ? '$textSuccess'
      : '$textSubdued';
    const finalGasFeeFiatValueBN = new BigNumber(
      gasFeeDisplayValues.gasFeeFiatValue ?? '',
    );
    const shouldRenderGasFeeFiatValue =
      !finalGasFeeFiatValueBN.isNaN() && finalGasFeeFiatValueBN.isFinite();
    return (
      <SizableText size="$bodyMd" color={gasFeeTextColor}>
        {gasFeeDisplayValues.isRefunded ? '+' : null}
        <NumberSizeableText
          size="$bodyMd"
          color={gasFeeTextColor}
          formatter="balance"
        >
          {gasFeeDisplayValues.gasFee}
        </NumberSizeableText>
        {` ${txHistory?.baseInfo.fromNetwork?.symbol ?? ''}${
          gasFeeDisplayValues.isRefunded ? ' ' : ''
        }`}
        (
        <NumberSizeableText
          color={gasFeeTextColor}
          size="$bodyMd"
          formatter="value"
          formatterOptions={{
            currency: displayCurrencySymbol,
          }}
        >
          {shouldRenderGasFeeFiatValue
            ? gasFeeDisplayValues.gasFeeFiatValue
            : '--'}
        </NumberSizeableText>
        )
        {gasFeeDisplayValues.isRefunded
          ? ` · ${intl.formatMessage({
              id: ETranslations.sui_rebate_refunded,
            })}`
          : null}
      </SizableText>
    );
  }, [
    currencyMap,
    displayCurrencyId,
    displayCurrencySymbol,
    historySourceCurrencyId,
    intl,
    isPrivateSendHistory,
    privateSendTokenDisplayPriceMap,
    txHistory,
  ]);

  const renderRate = useCallback(() => {
    let rate = txHistory?.swapInfo.instantRate;
    if (
      txHistory &&
      !isPrivateSendHistory &&
      [
        txHistory.baseInfo.fromToken.balanceMultiplier,
        txHistory.baseInfo.toToken.balanceMultiplier,
      ].some(tokenRebaseUtils.isScalingBalanceMultiplier)
    ) {
      const displayFromAmount = getSwapHistoryDisplayFromAmount(txHistory);
      const displayRate = new BigNumber(
        getSwapHistoryDisplayToAmount(txHistory) ?? '',
      ).dividedBy(displayFromAmount);
      rate =
        displayRate.isFinite() && displayRate.gt(0)
          ? displayRate.toFixed()
          : getSwapDisplayRate(
              rate ?? '',
              txHistory.baseInfo.fromToken.balanceMultiplier,
              txHistory.baseInfo.toToken.balanceMultiplier,
            );
    }
    return (
      <SwapRateInfoItem
        rate={rate}
        fromToken={txHistory?.baseInfo.fromToken}
        toToken={txHistory?.baseInfo.toToken}
      />
    );
  }, [isPrivateSendHistory, txHistory]);

  const renderProtocolFee = useCallback(() => {
    if (txHistory?.swapInfo.hideProtocolFee) {
      return null;
    }
    const protocolFee = txHistory?.swapInfo.protocolFee;
    const protocolFeeBN = new BigNumber(protocolFee ?? 0);
    const positiveOtherFeeInfos = txHistory?.swapInfo.otherFeeInfos?.filter(
      (item) => {
        const amountBN = new BigNumber(item.amount ?? 0);
        return !amountBN.isNaN() && amountBN.gt(0);
      },
    );

    if (positiveOtherFeeInfos?.length && protocolFeeBN.isZero()) {
      return (
        <Stack alignItems="flex-end" gap="$1">
          {positiveOtherFeeInfos.map((item, index) => (
            <SizableText
              key={`${item.token.networkId}-${item.token.contractAddress}-${index}`}
              size="$bodyMd"
              color="$textSubdued"
            >
              <NumberSizeableText
                size="$bodyMd"
                color="$textSubdued"
                formatter="balance"
              >
                {item.amount}
              </NumberSizeableText>
              {` ${item.token.symbol}`}
            </SizableText>
          ))}
        </Stack>
      );
    }

    if (isNil(protocolFee)) {
      return null;
    }
    const displayProtocolFee =
      convertSwapHistoryFiatValue({
        currencyMap,
        sourceCurrency: historySourceCurrencyId,
        targetCurrency: displayCurrencyId,
        value: protocolFee,
      }) ?? protocolFee.toString();

    return (
      <NumberSizeableText
        size="$bodyMd"
        color="$textSubdued"
        formatter="value"
        formatterOptions={{
          currency: displayCurrencySymbol,
        }}
      >
        {displayProtocolFee}
      </NumberSizeableText>
    );
  }, [
    currencyMap,
    displayCurrencyId,
    displayCurrencySymbol,
    historySourceCurrencyId,
    txHistory?.swapInfo.hideProtocolFee,
    txHistory?.swapInfo.otherFeeInfos,
    txHistory?.swapInfo.protocolFee,
  ]);

  const renderSwapHistoryDetails = useCallback(() => {
    if (!txHistory) {
      return null;
    }
    const protocolFeeContent = renderProtocolFee();
    const shouldRenderReceiver =
      !isPrivateSendHistory || Boolean(txHistory.txInfo.receiver);

    return (
      <>
        <Stack>{renderSwapAssetsChange()}</Stack>
        {isPrivateSendHistory ? (
          <PrivateSendProgress
            status={txHistory.status}
            extraStatus={txHistory.extraStatus}
            crossChainStatus={txHistory.crossChainStatus}
          />
        ) : (
          <SwapHistoryOrderProgress
            status={txHistory.status}
            crossChainStatus={txHistory.crossChainStatus}
          />
        )}
        <Stack>
          <InfoItemGroup>
            <InfoItem
              label={intl.formatMessage({
                id: ETranslations.swap_history_detail_order_status,
              })}
              renderContent={renderSwapOrderStatus()}
              compactAll
            />
            <InfoItem
              label={intl.formatMessage({
                id: ETranslations.swap_history_detail_date,
              })}
              renderContent={renderSwapDate()}
              compactAll
            />
            {renderSwapLongPendingWarning()}
            {txHistory?.crossChainStatus &&
            txHistory.status !== ESwapTxHistoryStatus.EXPIRED &&
            (txHistory.status !== ESwapTxHistoryStatus.REFUNDED ||
              txHistory.crossChainStatus === ESwapCrossChainStatus.REFUNDED) ? (
              <InfoItem
                label={intl.formatMessage({
                  id: ETranslations.swap_history_detail_order_detail,
                })}
                renderContent={renderSwapCrossChainStatus()}
                compactAll
              />
            ) : null}
          </InfoItemGroup>
          <Divider mx="$5" />
          <InfoItemGroup>
            <InfoItem
              label={intl.formatMessage({
                id: isPrivateSendHistory
                  ? ETranslations.global_from
                  : ETranslations.swap_history_detail_pay_address,
              })}
              renderContent={txHistory.txInfo.sender}
              showCopy
              description={
                <AddressInfo
                  address={txHistory.txInfo.sender}
                  networkId={txHistory.accountInfo?.sender.networkId}
                  accountId={txHistory.accountInfo?.sender.accountId}
                />
              }
            />
            {shouldRenderReceiver ? (
              <InfoItem
                label={intl.formatMessage({
                  id: isPrivateSendHistory
                    ? ETranslations.global_to
                    : ETranslations.swap_history_detail_received_address,
                })}
                renderContent={txHistory.txInfo.receiver}
                description={
                  <AddressInfo
                    address={txHistory.txInfo.receiver}
                    networkId={txHistory.accountInfo?.receiver.networkId}
                    accountId={txHistory.accountInfo?.receiver.accountId}
                  />
                }
                showCopy
              />
            ) : null}
            {renderSwapTransactionIdRows()}
            <XmrTxKeyInfoItem
              xmrTxKeys={xmrTxKeys}
              testID="swap-history-xmr-tx-key"
            />
            <InfoItem
              label={intl.formatMessage({
                id: ETranslations.swap_history_detail_network_fee,
              })}
              renderContent={renderNetworkFee()}
            />
          </InfoItemGroup>
          <Divider mx="$5" />
          <InfoItemGroup>
            <InfoItem
              disabledCopy
              label={intl.formatMessage({
                id: ETranslations.swap_history_detail_provider,
              })}
              renderContent={renderSwapProvider()}
            />
            {shouldRenderOrderId ? (
              <InfoItem
                label={intl.formatMessage({
                  id: ETranslations.Limit_order_history_order_id,
                })}
                renderContent={shortenSwapOrderId(providerOrderId)}
                copyContent={providerOrderId}
                showCopy
                openWithUrl={
                  providerOrderExplorerUrl
                    ? () => onViewInBrowser(providerOrderExplorerUrl)
                    : undefined
                }
              />
            ) : null}
            {isPrivateSendHistory ? null : (
              <InfoItem
                disabledCopy
                label={intl.formatMessage({
                  id: ETranslations.swap_history_detail_rate,
                })}
                renderContent={renderRate()}
              />
            )}
            {!isPrivateSendHistory && protocolFeeContent ? (
              <InfoItem
                disabledCopy
                label={intl.formatMessage({
                  id: ETranslations.swap_history_detail_protocol_fee,
                })}
                renderContent={protocolFeeContent}
              />
            ) : null}

            {!isPrivateSendHistory && txHistory?.swapInfo?.surplus ? (
              <InfoItem
                disabledCopy
                label={intl.formatMessage({
                  id: ETranslations.swap_history_detail_surplus,
                })}
                renderContent={`${txHistory.swapInfo.surplus} ${txHistory.baseInfo.toToken.symbol}`}
              />
            ) : null}
          </InfoItemGroup>
        </Stack>
      </>
    );
  }, [
    intl,
    renderNetworkFee,
    renderProtocolFee,
    renderRate,
    renderSwapAssetsChange,
    renderSwapCrossChainStatus,
    renderSwapDate,
    renderSwapLongPendingWarning,
    renderSwapOrderStatus,
    renderSwapProvider,
    renderSwapTransactionIdRows,
    xmrTxKeys,
    shouldRenderOrderId,
    providerOrderId,
    providerOrderExplorerUrl,
    onViewInBrowser,
    isPrivateSendHistory,
    txHistory,
  ]);

  const onDeleteOneHistory = useCallback(() => {
    Dialog.show({
      title: intl.formatMessage({
        id: ETranslations.swap_history_detail_clear_title,
      }),
      onConfirm: async () => {
        await backgroundApiProxy.serviceSwap.cleanOneSwapHistory(
          txHistory?.txInfo ?? {},
        );
        void backgroundApiProxy.serviceApp.showToast({
          method: 'success',
          title: intl.formatMessage({
            id: ETranslations.settings_clear_successful,
          }),
        });
        defaultLogger.swap.cleanSwapOrder.cleanSwapOrder({
          cleanFrom: ESwapCleanHistorySource.DETAIL,
        });
        navigation.pop();
      },
      onConfirmText: intl.formatMessage({
        id: ETranslations.global_clear,
      }),
      onCancelText: intl.formatMessage({ id: ETranslations.global_cancel }),
    });
  }, [intl, navigation, txHistory?.txInfo]);

  const headerRight = useCallback(
    () =>
      shouldShowSwapLocalData && txHistory ? (
        <Button
          variant="tertiary"
          onPress={onDeleteOneHistory}
          testID="swap-header-right-btn"
        >
          {intl.formatMessage({ id: ETranslations.global_clear })}
        </Button>
      ) : null,
    [intl, onDeleteOneHistory, shouldShowSwapLocalData, txHistory],
  );

  const tradeAgainParams = useMemo(
    () => buildSwapHistoryTradeAgainParams(txHistory),
    [txHistory],
  );
  const onTradeAgainFromSource = route.params?.onTradeAgain;
  const canTradeAgain = useSwapHistoryTradeAgainAllowed(
    tradeAgainParams,
    onTradeAgainFromSource,
  );
  const latestTradeAgainParamsRef = useRef(tradeAgainParams);
  latestTradeAgainParamsRef.current = tradeAgainParams;
  const onSupport = useCallback(() => {
    const supportUrl = txHistory?.swapInfo.supportUrl;
    if (!supportUrl) return;
    if (supportUrl.includes(SUPPORT_URL)) {
      void showIntercom();
    } else {
      onViewInBrowser(supportUrl);
    }
  }, [onViewInBrowser, txHistory?.swapInfo.supportUrl]);
  const onTradeAgain = useCallback(() => {
    if (
      !txHistory ||
      !tradeAgainParams ||
      !canTradeAgain ||
      tradeAgainNavigationPendingRef.current
    )
      return;
    tradeAgainNavigationPendingRef.current = true;
    void (async () => {
      let navigated = false;
      try {
        defaultLogger.swap.swapHistoryTradeAgain.swapHistoryTradeAgainClick({
          status: txHistory.status,
          swapType: tradeAgainParams.swapTabSwitchType,
          fromTokenSymbol: tradeAgainParams.importFromToken.symbol,
          fromNetworkId: tradeAgainParams.importFromToken.networkId,
          toTokenSymbol: tradeAgainParams.importToToken.symbol,
          toNetworkId: tradeAgainParams.importToToken.networkId,
          source: 'swapHistoryDetail',
        });
        const reset = resetSwapHistoryRecipient(
          onTradeAgainFromSource?.storeName,
        );
        cancelTradeAgainResetRef.current = reset.cancel;
        const ready = await reset.promise;
        const latestParams = latestTradeAgainParamsRef.current;
        if (
          !ready ||
          !routeNavigation.isFocused() ||
          !latestParams ||
          onTradeAgainFromSource?.isAllowed(latestParams) === false
        )
          return;
        if (onTradeAgainFromSource?.handle(latestParams)) {
          navigation.popStack();
        } else if (!reset.scoped) {
          navigation.replace(EModalSwapRoutes.SwapMainLand, latestParams);
        } else {
          return;
        }
        navigated = true;
      } catch {
        if (routeNavigation.isFocused()) {
          Toast.error({
            title: intl.formatMessage({
              id: ETranslations.global_an_error_occurred,
            }),
          });
        }
      } finally {
        cancelTradeAgainResetRef.current = undefined;
        if (!navigated) tradeAgainNavigationPendingRef.current = false;
      }
    })();
  }, [
    canTradeAgain,
    intl,
    navigation,
    onTradeAgainFromSource,
    routeNavigation,
    tradeAgainParams,
    txHistory,
  ]);

  return (
    <Page scrollEnabled>
      <Page.Header
        headerTitle={intl.formatMessage({
          id: isPrivateSendHistory
            ? ETranslations.private_send_private_send
            : ETranslations.swap_history_detail_title,
        })}
        headerRight={headerRight}
      />
      <Page.Body>{renderSwapHistoryDetails()}</Page.Body>
      <SwapHistoryFooter
        canTradeAgain={canTradeAgain}
        hasSupport={Boolean(txHistory?.swapInfo.supportUrl)}
        onTradeAgain={onTradeAgain}
        onSupport={onSupport}
      />
    </Page>
  );
};

export default function SwapHistoryDetailModalWithProvider() {
  return (
    <AccountSelectorProviderMirror
      config={{
        sceneName: EAccountSelectorSceneName.swap,
      }}
      enabledNum={[0, 1]}
    >
      <SwapHistoryDetailModal />
    </AccountSelectorProviderMirror>
  );
}
