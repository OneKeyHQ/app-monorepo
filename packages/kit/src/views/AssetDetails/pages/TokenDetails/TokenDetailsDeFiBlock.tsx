import { useCallback, useEffect, useMemo, useRef } from 'react';

import BigNumber from 'bignumber.js';
import { useIntl } from 'react-intl';

import {
  Dialog,
  Illustration,
  SizableText,
  Skeleton,
  XStack,
  YStack,
  getFontSize,
} from '@onekeyhq/components';
import backgroundApiProxy from '@onekeyhq/kit/src/background/instance/backgroundApiProxy';
import { Currency } from '@onekeyhq/kit/src/components/Currency';
import useAppNavigation from '@onekeyhq/kit/src/hooks/useAppNavigation';
import { usePromiseResult } from '@onekeyhq/kit/src/hooks/usePromiseResult';
import { useUserWalletProfile } from '@onekeyhq/kit/src/hooks/useUserWalletProfile';
import { convertFiat } from '@onekeyhq/kit/src/utils/fiatConvert';
import { ASTERISK_DROP } from '@onekeyhq/kit/src/views/Earn/components/desktopHome/EarnTickingTotal';
import { useIsEarnPhoneSheet } from '@onekeyhq/kit/src/views/Earn/earnPhoneRollout';
import { EarnNavigation } from '@onekeyhq/kit/src/views/Earn/earnUtils';
import {
  getEarnAnalyticsLayout,
  useIsEarnDesktopDesign,
} from '@onekeyhq/kit/src/views/Earn/hooks/useEarnLayout';
import { shouldHandEarnWindowsToExpandTab } from '@onekeyhq/kit/src/views/Earn/openExtensionEarnHomeInExpandTab';
import {
  getEarnDepositOffersMaxApr,
  getEarnYearlyEstimate,
} from '@onekeyhq/kit/src/views/Earn/utils/availableAssetsUtils';
import {
  useCurrencyPersistAtom,
  useSettingsPersistAtom,
  useSettingsValuePersistAtom,
} from '@onekeyhq/kit-bg/src/states/jotai/atoms';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import { defaultLogger } from '@onekeyhq/shared/src/logger/logger';
import { listItemPressStyle } from '@onekeyhq/shared/src/style';
import cacheUtils from '@onekeyhq/shared/src/utils/cacheUtils';
import { generateUUID } from '@onekeyhq/shared/src/utils/miscUtils';
import timerUtils from '@onekeyhq/shared/src/utils/timerUtils';

interface ITokenDetailsDeFiBlockProps {
  networkId: string;
  tokenAddress: string;
  walletType?: string;
  tokenLogoURI?: string;
  // Aggregate-token mode: member (networkId, address) pairs. When set, the
  // symbol lookup walks the members and the protocol list is NOT filtered by
  // network, so the banner shows the highest APY across all networks and taps
  // into the cross-network protocol list.
  aggregateTokens?: { networkId: string; address: string }[];
  // The balance's value, in balanceFiatCurrency: the second line is what it
  // earns in a year at the best rate (P500)
  balanceFiatValue?: string;
  balanceFiatCurrency?: string;
}

type ITokenDetailsDeFiBlockResult = {
  symbolInfo: Awaited<
    ReturnType<
      typeof backgroundApiProxy.serviceStaking.findSymbolByTokenAddress
    >
  >;
  maxApr: number;
  protocolList: Awaited<
    ReturnType<typeof backgroundApiProxy.serviceStaking.getProtocolList>
  >;
  blockData: Awaited<
    ReturnType<typeof backgroundApiProxy.serviceStaking.getBlockRegion>
  >;
} | null;

type ITokenDetailsDeFiBlockCacheValue = {
  result: ITokenDetailsDeFiBlockResult;
};

// Module-level cache: prevents skeleton flash on remount when scrolling
const earnResultCache = new cacheUtils.LRUCache<
  string,
  ITokenDetailsDeFiBlockCacheValue
>({
  max: 50,
  ttl: timerUtils.getTimeDurationMs({ minute: 10 }),
  ttlAutopurge: true,
});

// The year's earnings on the balance, written as the home writes its
// holdings' (EarnDesktopHoldCard): "≈" in front, but under a cent, where the
// value already reads "< 0.01"; hidden, it stays, or its absence would tell
function YearlyEstimateLine({
  yearly,
  sourceCurrency,
}: {
  yearly: string;
  sourceCurrency?: string;
}) {
  const intl = useIntl();
  const [{ currencyMap }] = useCurrencyPersistAtom();
  const [{ currencyInfo }] = useSettingsPersistAtom();
  const [{ hideValue: isHidden }] = useSettingsValuePersistAtom();
  const shown = new BigNumber(
    convertFiat({
      value: yearly,
      sourceCurrency: sourceCurrency ?? currencyInfo.id,
      targetCurrency: currencyInfo.id,
      currencyMap,
    }),
  );
  const isUnderCent = shown.gt(0) && shown.lt(0.01);
  return (
    <XStack ai="baseline" gap="$1">
      {isHidden || !isUnderCent ? (
        <SizableText size="$bodyMd" color="$textSubdued">
          ≈
        </SizableText>
      ) : null}
      <Currency
        hideValue
        size="$bodyMd"
        color="$textSubdued"
        formatter="value"
        sourceCurrency={sourceCurrency}
        numberOfLines={1}
        y={
          isHidden
            ? Math.round(getFontSize('$bodyMd') * ASTERISK_DROP)
            : undefined
        }
      >
        {yearly}
      </Currency>
      <SizableText size="$bodyMd" color="$textSubdued" numberOfLines={1}>
        {intl.formatMessage({ id: ETranslations.earn_a_year__title })}
      </SizableText>
    </XStack>
  );
}

export function TokenDetailsDeFiBlock({
  networkId,
  tokenAddress,
  walletType,
  tokenLogoURI,
  aggregateTokens,
  balanceFiatValue,
  balanceFiatCurrency,
}: ITokenDetailsDeFiBlockProps) {
  const intl = useIntl();
  const navigation = useAppNavigation();
  const { isSoftwareWalletOnlyUser } = useUserWalletProfile();
  // Where the phone design runs, the Earn panel is pushed in the token's
  // sheet (P501); the desktop design's window opens over it
  const isEarnDesktopDesign = useIsEarnDesktopDesign();
  const isEarnPhoneSheet = useIsEarnPhoneSheet();
  const usesOffersPanel =
    isEarnDesktopDesign ||
    isEarnPhoneSheet ||
    shouldHandEarnWindowsToExpandTab();
  const requestIdRef = useRef(generateUUID());
  const isUnmountedRef = useRef(false);

  // Aggregate mode resolves against the member set, and different wallets can
  // aggregate different member networks under the same mock networkId/$key —
  // fingerprint the members so each set gets its own cache entry.
  const memberFingerprint = aggregateTokens?.length
    ? aggregateTokens
        .map((member) => `${member.networkId}:${member.address}`)
        .toSorted()
        .join(',')
    : '';
  const cacheKey = `${networkId}_${tokenAddress}_${memberFingerprint}`;
  // Aggregate mode shows protocols across all member networks (no filter).
  const protocolFilterNetworkId = aggregateTokens?.length
    ? undefined
    : networkId;
  // `undefined` means cache miss; `null` means cached "no DeFi banner".
  // The cache wraps values in `{ result }` so we can distinguish the two cases.
  const cachedEntry = useMemo(() => earnResultCache.get(cacheKey), [cacheKey]);
  const hasCachedResult = cachedEntry !== undefined;
  const cachedResult = cachedEntry?.result;

  const { result: earnResult, isLoading } = usePromiseResult(
    async () => {
      if (hasCachedResult) {
        return cachedResult;
      }

      // Aggregate mode resolves the symbol across the member networks; single
      // mode is just a one-element member list.
      const lookupTargets = aggregateTokens?.length
        ? aggregateTokens
        : [{ networkId, address: tokenAddress }];
      const symbolInfos = await Promise.all(
        lookupTargets.map((target) =>
          backgroundApiProxy.serviceStaking.findSymbolByTokenAddress({
            networkId: target.networkId,
            tokenAddress: target.address,
          }),
        ),
      );
      const symbolInfo = symbolInfos.find(Boolean) ?? null;
      if (isUnmountedRef.current) {
        return undefined;
      }
      if (!symbolInfo) {
        earnResultCache.set(cacheKey, { result: null });
        return null;
      }
      let protocolList;
      try {
        protocolList = await backgroundApiProxy.serviceStaking.getProtocolList({
          symbol: symbolInfo.symbol,
          filterNetworkId: protocolFilterNetworkId,
          includeWithdrawOnly: true,
          requestId: requestIdRef.current,
        });
      } catch {
        // Transient error — don't cache so retry happens on next mount
        return null;
      }
      if (isUnmountedRef.current) {
        return undefined;
      }
      if (!Array.isArray(protocolList) || !protocolList.length) {
        earnResultCache.set(cacheKey, { result: null });
        return null;
      }
      // "Earn up to x%" promises only what a deposit can earn: with no offer
      // taking deposits (withdraw-only, redeem) the block stays hidden
      const maxApr = getEarnDepositOffersMaxApr(protocolList);
      if (maxApr === 0) {
        earnResultCache.set(cacheKey, { result: null });
        return null;
      }
      const blockData = await backgroundApiProxy.serviceStaking.getBlockRegion({
        requestId: requestIdRef.current,
      });
      if (isUnmountedRef.current) {
        return undefined;
      }
      const data = { symbolInfo, maxApr, protocolList, blockData };
      earnResultCache.set(cacheKey, { result: data });
      return data;
    },
    [
      networkId,
      tokenAddress,
      cacheKey,
      hasCachedResult,
      cachedResult,
      aggregateTokens,
      protocolFilterNetworkId,
    ],
    {
      watchLoading: true,
      ...(hasCachedResult ? { initResult: cachedResult } : {}),
    },
  );

  const renderState = useMemo(() => {
    if (isLoading && earnResult === undefined) {
      return 'loading';
    }
    if (!earnResult) {
      return 'hidden';
    }
    return 'content';
  }, [earnResult, isLoading]);

  useEffect(
    () => () => {
      isUnmountedRef.current = true;
      void backgroundApiProxy.serviceStaking.abortPendingRequestsByRequestId({
        requestId: requestIdRef.current,
      });
    },
    [],
  );

  const handlePress = useCallback(async () => {
    if (!earnResult) return;

    if (earnResult.blockData) {
      Dialog.show({
        icon: earnResult.blockData.icon.icon,
        title: earnResult.blockData.title.text,
        description: earnResult.blockData.description.text,
        showCancelButton: false,
        onConfirmText: intl.formatMessage({
          id: ETranslations.global_got_it,
        }),
        onConfirm: async ({ close }) => {
          await close?.();
        },
      });
      return;
    }

    const symbol = earnResult.symbolInfo?.symbol ?? '';
    const protocolList = earnResult.protocolList ?? [];

    if (!networkId || !symbol || protocolList.length === 0) {
      return;
    }

    defaultLogger.wallet.walletActions.actionEarn({
      walletType: walletType ?? '',
      networkId,
      source: 'tokenDetails',
      isSoftwareWalletOnlyUser,
      layout: getEarnAnalyticsLayout(isEarnDesktopDesign),
    });

    // In aggregate mode `networkId` is the mock aggregate id: the panel
    // opens on the deposit offer's network and lists every network's offers
    await EarnNavigation.openEarnForToken(navigation, {
      symbol,
      logoURI: tokenLogoURI,
      protocolList,
      networkId: protocolFilterNetworkId,
      allNetworks: !protocolFilterNetworkId,
      filterNetworkId: protocolFilterNetworkId,
      inSheet: !isEarnDesktopDesign,
      useOffersPanel: usesOffersPanel,
    });
  }, [
    earnResult,
    intl,
    networkId,
    walletType,
    isSoftwareWalletOnlyUser,
    isEarnDesktopDesign,
    usesOffersPanel,
    navigation,
    tokenLogoURI,
    protocolFilterNetworkId,
  ]);

  // Show skeleton only on first load (no cache). Cache also stores null for
  // "no DeFi banner", so remounts do not flash skeleton again.
  if (renderState === 'loading') {
    return (
      <XStack
        bg="$bgSubdued"
        borderRadius="$4"
        borderCurve="continuous"
        px="$5"
        py="$3"
        mx="$5"
        mb="$5"
        alignItems="center"
        gap="$3"
      >
        <Skeleton w={48} h={48} borderRadius="$2" />
        <YStack flex={1} gap="$1">
          <Skeleton.BodyMd />
          <Skeleton.BodySm />
        </YStack>
      </XStack>
    );
  }

  // No earn data available
  if (renderState === 'hidden' || !earnResult) {
    return null;
  }

  const yearlyEstimate = usesOffersPanel
    ? getEarnYearlyEstimate({
        fiatValue: balanceFiatValue,
        apr: earnResult.maxApr,
      })
    : undefined;

  return (
    <XStack
      bg="$bgSubdued"
      borderRadius="$4"
      borderCurve="continuous"
      px="$2"
      mx="$5"
      mb="$5"
      alignItems="center"
      userSelect="none"
      gap="$1"
      onPress={handlePress}
      {...listItemPressStyle}
    >
      <Illustration name="BlockCoins" size={72} />
      <YStack flex={1} gap="$1">
        <SizableText size="$bodyMdMedium">
          {intl.formatMessage(
            { id: ETranslations.wallet_banner_defi_title },
            // eslint-disable-next-line @typescript-eslint/no-unsafe-call
            { number: `${earnResult.maxApr.toFixed(1)}%` },
          )}
        </SizableText>
        {yearlyEstimate ? (
          <YearlyEstimateLine
            yearly={yearlyEstimate}
            sourceCurrency={balanceFiatCurrency}
          />
        ) : (
          <SizableText color="$textSubdued">
            {intl.formatMessage({ id: ETranslations.wallet_banner_defi_desc })}
          </SizableText>
        )}
      </YStack>
    </XStack>
  );
}
