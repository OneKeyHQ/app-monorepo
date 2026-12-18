import { type ReactNode, memo, useCallback, useMemo, useState } from 'react';

import BigNumber from 'bignumber.js';
import { useIntl } from 'react-intl';

import {
  Accordion,
  Divider,
  HeightTransition,
  Icon,
  Keyboard,
  LottieView,
  NumberSizeableText,
  SizableText,
  XStack,
  YStack,
} from '@onekeyhq/components';
import { useDebounce } from '@onekeyhq/kit/src/hooks/useDebounce';
import {
  useSwapFromTokenAmountAtom,
  useSwapLimitExpirationTimeAtom,
  useSwapLimitPartiallyFillAtom,
  useSwapQuoteListAtom,
  useSwapSelectFromTokenAtom,
  useSwapSelectToTokenAtom,
  useSwapTypeSwitchAtom,
} from '@onekeyhq/kit/src/states/jotai/contexts/swap';
import {
  ESwapQuoteUiPhase,
  isSwapQuoteActionable,
  resolveSwapQuoteForDisplay,
} from '@onekeyhq/kit/src/states/jotai/contexts/swap/quoteProgress';
import {
  useInAppNotificationAtom,
  useSettingsPersistAtom,
} from '@onekeyhq/kit-bg/src/states/jotai/atoms';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import platformEnv from '@onekeyhq/shared/src/platformEnv';
import accountUtils from '@onekeyhq/shared/src/utils/accountUtils';
import { formatSwapQuoteDuration } from '@onekeyhq/shared/src/utils/swapQuoteDurationUtils';
import {
  SWAP_QUOTE_INPUT_DEBOUNCE_MS,
  swapSlippageDecimal,
  swapSlippageWillAheadMinValue,
} from '@onekeyhq/shared/types/swap/SwapProvider.constants';
import {
  EProtocolOfExchange,
  ESwapDirectionType,
  ESwapSlippageSegmentKey,
  ESwapTabSwitchType,
  type IFetchQuoteResult,
  type ISwapTokenBase,
} from '@onekeyhq/shared/types/swap/types';

import LimitExpirySelect from '../../components/LimitExpirySelect';
import LimitPartialFillSelect from '../../components/LimitPartialFillSelect';
import SwapApprovingItem from '../../components/SwapApprovingItem';
import SwapCommonInfoItem from '../../components/SwapCommonInfoItem';
import SwapProviderInfoItem from '../../components/SwapProviderInfoItem';
import SwapQuoteResultRate from '../../components/SwapQuoteResultRate';
import SwapRefreshButton from '../../components/SwapRefreshButton';
import { useSwapAddressInfo } from '../../hooks/useSwapAccount';
import { useSwapLimitConfigMaps } from '../../hooks/useSwapGlobal';
import { useSwapSlippageActions } from '../../hooks/useSwapSlippageActions';
import {
  useSwapQuoteLoading,
  useSwapQuoteProgressState,
} from '../../hooks/useSwapState';
import { SwapTestIDs } from '../../testIDs';
import { getSwapDisplayRate } from '../../utils/swapAmountUtils';
import { getSwapQuoteTokenTaxPercentages } from '../../utils/swapTokenTaxUtils';

import SwapApproveAllowanceSelectContainer from './SwapApproveAllowanceSelectContainer';
import SwapQuoteRiskAlert from './SwapQuoteRiskAlert';
import SwapSlippageTriggerContainer from './SwapSlippageTriggerContainer';

interface ISwapQuoteResultProps {
  quoteResult?: IFetchQuoteResult;
  fixedReverseRate?: boolean;
  hasXmrQuoteAddresses?: boolean;
  onOpenProviderList?: () => void;
  refreshAction: (manual?: boolean) => void;
}

const SWAP_ACCORDION_VALUE = 'swap_accordion_value';

function SwapQuoteResultAccordion({
  children,
  disabled,
  refreshAction,
  renderTrigger,
  footer,
}: {
  children: ReactNode;
  disabled: boolean;
  refreshAction?: () => void;
  renderTrigger: (open: boolean) => ReactNode;
  footer?: ReactNode;
}) {
  const [isOpen, setIsOpen] = useState(false);

  const onValueChange = useCallback((value: string) => {
    const nextIsOpen = value === SWAP_ACCORDION_VALUE;
    setIsOpen(nextIsOpen);
    if (nextIsOpen) {
      Keyboard.dismiss();
    }
  }, []);

  return (
    <YStack gap="$3">
      <Accordion
        type="single"
        collapsible
        value={isOpen ? SWAP_ACCORDION_VALUE : ''}
        onValueChange={onValueChange}
      >
        <Accordion.Item value={SWAP_ACCORDION_VALUE}>
          <XStack alignItems="center" gap="$1">
            {refreshAction ? (
              <SwapRefreshButton refreshAction={refreshAction} />
            ) : null}
            <Accordion.Trigger
              unstyled
              {...(platformEnv.isNative ? {} : { type: 'button' })}
              testID={SwapTestIDs.quoteDetailsToggle}
              flex={1}
              minWidth={0}
              borderWidth={0}
              bg="$transparent"
              p="$0"
              cursor="pointer"
              disabled={disabled}
            >
              {({ open }: { open: boolean }) => renderTrigger(open)}
            </Accordion.Trigger>
          </XStack>
          <HeightTransition hide={!isOpen}>
            <Accordion.Content
              forceMount
              gap="$4"
              p="$0"
              pointerEvents={isOpen ? 'auto' : 'none'}
              aria-hidden={!isOpen}
              accessibilityElementsHidden={!isOpen}
              importantForAccessibility={
                isOpen ? 'auto' : 'no-hide-descendants'
              }
              {...(platformEnv.isNative ? {} : { inert: !isOpen })}
            >
              {children}
            </Accordion.Content>
          </HeightTransition>
        </Accordion.Item>
      </Accordion>
      {footer}
    </YStack>
  );
}

const SwapQuoteResult = ({
  fixedReverseRate,
  hasXmrQuoteAddresses = true,
  onOpenProviderList,
  quoteResult,
  refreshAction,
}: ISwapQuoteResultProps) => {
  const [fromToken] = useSwapSelectFromTokenAtom();
  const [toToken] = useSwapSelectToTokenAtom();
  const [fromTokenAmount] = useSwapFromTokenAmountAtom();
  const [settingsPersistAtom] = useSettingsPersistAtom();
  const [swapQuoteList] = useSwapQuoteListAtom();
  const swapFromAddressInfo = useSwapAddressInfo(ESwapDirectionType.FROM);
  // External-wallet accounts pay the fee estimated by the connected wallet
  // itself, so the "Free" claim never holds; show the real quoted fee, and
  // fall back to the "zero fee with OneKey wallet" promo copy only when the
  // quote carries no fee estimate (OK-61254).
  const fromAccountId = swapFromAddressInfo?.accountInfo?.account?.id;
  const isExternalAccount = useMemo(
    () =>
      fromAccountId
        ? accountUtils.isExternalAccount({ accountId: fromAccountId })
        : false,
    [fromAccountId],
  );

  const [
    { swapApprovingTransaction, swapApprovingLoading },
    setInAppNotificationAtom,
  ] = useInAppNotificationAtom();
  const [swapLimitExpirySelect, setSwapLimitExpirySelect] =
    useSwapLimitExpirationTimeAtom();
  const [swapLimitPartiallyFill, setSwapLimitPartiallyFill] =
    useSwapLimitPartiallyFillAtom();
  const swapQuoteLoading = useSwapQuoteLoading();
  const {
    displayQuote,
    isQuotePresentationLoading,
    phase: quoteUiPhase,
  } = useSwapQuoteProgressState();
  const [swapTypeSwitch] = useSwapTypeSwitchAtom();
  const intl = useIntl();
  const { onSlippageHandleClick, slippageItem } = useSwapSlippageActions();
  const quoteResultForDisplay = resolveSwapQuoteForDisplay({
    quoteResult,
    displayQuote,
    phase: quoteUiPhase,
  });
  const hasQuoteResultForDisplay = isSwapQuoteActionable(quoteResultForDisplay);
  const quoteDuration = formatSwapQuoteDuration({
    estTime: quoteResultForDisplay?.estTime,
    estimatedTime: quoteResultForDisplay?.estimatedTime,
  });
  const mobileCustomSlippageInfo = useMemo(() => {
    if (
      !platformEnv.isNative ||
      slippageItem.key !== ESwapSlippageSegmentKey.CUSTOM
    ) {
      return undefined;
    }

    const displaySlippage = new BigNumber(slippageItem.value)
      .decimalPlaces(swapSlippageDecimal, BigNumber.ROUND_DOWN)
      .toFixed();
    const isCaution = slippageItem.value > swapSlippageWillAheadMinValue;

    return {
      value: `${displaySlippage}%`,
      textColor: isCaution ? ('$textCaution' as const) : ('$text' as const),
      iconColor: isCaution
        ? ('$iconCaution' as const)
        : ('$iconSubdued' as const),
    };
  }, [slippageItem.key, slippageItem.value]);

  const calculateTaxItem = useCallback(
    (taxPercentage: string, tokenInfo?: ISwapTokenBase) => {
      return (
        <SwapCommonInfoItem
          title={intl.formatMessage(
            {
              id: ETranslations.swap_page_buy_sell_tax,
            },
            { token: tokenInfo?.symbol ?? '' },
          )}
          isLoading={isQuotePresentationLoading}
          valueComponent={
            <SizableText size="$bodyMdMedium">{`${taxPercentage}%`}</SizableText>
          }
        />
      );
    },
    [intl, isQuotePresentationLoading],
  );

  const { buyTaxPercentage, sellTaxPercentage } =
    getSwapQuoteTokenTaxPercentages(quoteResultForDisplay);

  const quoting = isQuotePresentationLoading;

  const { limitOrderExpiryStepMap, limitOrderPartiallyFillStepMap } =
    useSwapLimitConfigMaps();
  const isWaitingForQuote =
    quoteUiPhase === ESwapQuoteUiPhase.Waiting && !hasQuoteResultForDisplay;
  const isStaleRefreshing = quoteUiPhase === ESwapQuoteUiPhase.StaleRefreshing;
  // OK-58690: a quote event error without any displayable result used to
  // render nothing at all here, which removed the manual refresh entry and
  // made this row pop in/out around auto refreshes. Keep the row mounted;
  // with no rate available it falls into the "failed to fetch the quote"
  // copy — an event failure is not a liquidity problem, so it must not
  // reuse the no-provider presentation.
  const isQuoteEventErrorWithoutResult =
    quoteUiPhase === ESwapQuoteUiPhase.Error && !quoteResultForDisplay;
  const showNoProvider =
    quoteUiPhase === ESwapQuoteUiPhase.ZeroProvider &&
    !hasQuoteResultForDisplay;

  const fromAmountDebounce = useDebounce(
    fromTokenAmount,
    SWAP_QUOTE_INPUT_DEBOUNCE_MS,
    {
      leading: true,
    },
  );
  if (
    !fromToken ||
    !toToken ||
    new BigNumber(fromTokenAmount.value).isNaN() ||
    new BigNumber(fromTokenAmount.value).isZero()
  ) {
    return null;
  }
  if (swapApprovingTransaction && swapApprovingLoading) {
    return (
      <SwapApprovingItem
        testID={SwapTestIDs.approveButton}
        approvingTransaction={swapApprovingTransaction}
        onComplete={() => {
          setInAppNotificationAtom((pre) => ({
            ...pre,
            swapApprovingLoading: false,
          }));
        }}
      />
    );
  }
  if (!hasXmrQuoteAddresses) {
    return null;
  }
  if (isWaitingForQuote) {
    return (
      <XStack alignItems="center">
        <XStack gap="$2">
          <SizableText size="$bodyMd" color="$text">
            {intl.formatMessage({
              id: ETranslations.swap_loading_content,
            })}
          </SizableText>
        </XStack>
        <XStack flex={1} justifyContent="flex-end">
          <LottieView
            source={require('@onekeyhq/kit/assets/animations/swap_loading.json')}
            autoPlay
            loop
            style={{
              width: 48,
              height: 20,
            }}
          />
        </XStack>
      </XStack>
    );
  }
  if (swapTypeSwitch === ESwapTabSwitchType.LIMIT) {
    if (
      quoteResultForDisplay?.protocol === EProtocolOfExchange.LIMIT &&
      !quoteResultForDisplay?.isWrapped
    ) {
      return !quoteResultForDisplay?.shouldWrappedToken &&
        quoteResultForDisplay?.info.provider ? (
        <YStack gap="$3">
          <SwapProviderInfoItem
            testID={SwapTestIDs.providerSelector}
            providerIcon={quoteResultForDisplay?.info.providerLogo ?? ''}
            providerName={quoteResultForDisplay?.info.providerName ?? ''}
            isBest={quoteResultForDisplay?.isBest}
            // isLoading={swapQuoteLoading}
            fromToken={fromToken}
            toToken={toToken}
            percentageFee={quoteResultForDisplay?.fee?.percentageFee}
            percentOriginFee={quoteResultForDisplay?.fee?.percentOriginFee}
            onPress={
              quoteResultForDisplay?.info.provider &&
              swapQuoteList?.length > 1 &&
              onOpenProviderList
                ? () => {
                    onOpenProviderList();
                  }
                : undefined
            }
          />
          {quoteDuration ? (
            <SwapCommonInfoItem
              title={intl.formatMessage({
                id: ETranslations.provider_swap_duration,
              })}
              isLoading={isQuotePresentationLoading}
              value={quoteDuration}
            />
          ) : null}

          <SwapQuoteRiskAlert
            quote={quoteResultForDisplay}
            fromToken={fromToken}
            toToken={toToken}
            isLoading={isQuotePresentationLoading}
            hasQuoteError={quoteUiPhase === ESwapQuoteUiPhase.Error}
          />
          <LimitExpirySelect
            currentSelectExpiryValue={swapLimitExpirySelect}
            onSelectExpiryValue={setSwapLimitExpirySelect}
            selectItems={limitOrderExpiryStepMap}
          />
          <LimitPartialFillSelect
            currentSelectPartiallyFillValue={swapLimitPartiallyFill}
            onSelectPartiallyFillValue={setSwapLimitPartiallyFill}
            selectItems={limitOrderPartiallyFillStepMap}
          />
        </YStack>
      ) : null;
    }
  }
  if (
    (swapTypeSwitch !== ESwapTabSwitchType.LIMIT ||
      quoteResultForDisplay?.isWrapped ||
      showNoProvider ||
      isQuoteEventErrorWithoutResult) &&
    fromToken &&
    toToken &&
    !new BigNumber(fromAmountDebounce.value).isZero() &&
    !new BigNumber(fromAmountDebounce.value).isNaN()
  ) {
    return (
      <SwapQuoteResultAccordion
        refreshAction={isQuotePresentationLoading ? undefined : refreshAction}
        disabled={
          !quoteResultForDisplay?.info.provider ||
          swapQuoteLoading ||
          isStaleRefreshing
        }
        footer={
          <SwapQuoteRiskAlert
            quote={quoteResultForDisplay}
            fromToken={fromToken}
            toToken={toToken}
            isLoading={isQuotePresentationLoading}
            hasQuoteError={quoteUiPhase === ESwapQuoteUiPhase.Error}
          />
        }
        renderTrigger={(open) => (
          <SwapQuoteResultRate
            fixedReverse={fixedReverseRate}
            rate={
              quoteResultForDisplay?.instantRate
                ? getSwapDisplayRate(
                    quoteResultForDisplay.instantRate,
                    fromToken.balanceMultiplier,
                    toToken.balanceMultiplier,
                  )
                : undefined
            }
            quoting={quoting}
            fromToken={fromToken}
            toToken={toToken}
            isBest={quoteResultForDisplay?.isBest}
            showBestBadge={!platformEnv.isNative}
            customSlippageValue={mobileCustomSlippageInfo?.value}
            customSlippageTextColor={mobileCustomSlippageInfo?.textColor}
            customSlippageIconColor={mobileCustomSlippageInfo?.iconColor}
            providerIcon={quoteResultForDisplay?.info.providerLogo ?? ''}
            isLoading={isQuotePresentationLoading}
            showNoProvider={showNoProvider}
            canOpenResult={Boolean(quoteResultForDisplay?.info.provider)}
            openResult={open}
          />
        )}
      >
        <Divider mt="$4" />
        {quoteResultForDisplay?.allowanceResult ? (
          <SwapApproveAllowanceSelectContainer
            allowanceResult={quoteResultForDisplay.allowanceResult}
            fromToken={quoteResultForDisplay.fromTokenInfo}
            isLoading={isQuotePresentationLoading}
          />
        ) : null}
        {quoteResultForDisplay?.info.provider ? (
          <SwapProviderInfoItem
            providerIcon={quoteResultForDisplay?.info.providerLogo ?? ''} // TODO default logo
            providerName={quoteResultForDisplay?.info.providerName ?? ''}
            isBest={quoteResultForDisplay?.isBest}
            isLoading={isQuotePresentationLoading}
            fromToken={fromToken}
            toToken={toToken}
            percentageFee={quoteResultForDisplay?.fee?.percentageFee}
            percentOriginFee={quoteResultForDisplay?.fee?.percentOriginFee}
            onPress={
              quoteResultForDisplay?.info.provider && onOpenProviderList
                ? () => {
                    onOpenProviderList();
                  }
                : undefined
            }
          />
        ) : null}
        {quoteDuration ? (
          <SwapCommonInfoItem
            title={intl.formatMessage({
              id: ETranslations.provider_swap_duration,
            })}
            isLoading={isQuotePresentationLoading}
            value={quoteDuration}
          />
        ) : null}
        {quoteResultForDisplay?.toAmount &&
        !quoteResultForDisplay?.unSupportSlippage &&
        !quoteResultForDisplay.isWrapped ? (
          <SwapSlippageTriggerContainer
            isLoading={isQuotePresentationLoading}
            onPress={onSlippageHandleClick}
            slippageItem={slippageItem}
          />
        ) : null}
        {(quoteResultForDisplay?.fee?.estimatedFeeFiatValue ||
          quoteResultForDisplay?.fee?.isFreeNetworkFee) &&
        !quoteResultForDisplay?.allowanceResult ? (
          <SwapCommonInfoItem
            title={intl.formatMessage({
              id: ETranslations.swap_page_provider_est_network_fee,
            })}
            isLoading={isQuotePresentationLoading}
            valueComponent={
              quoteResultForDisplay?.fee?.isFreeNetworkFee &&
              (!isExternalAccount ||
                !quoteResultForDisplay?.fee?.estimatedFeeFiatValue) ? (
                <XStack gap="$1" alignItems="center">
                  <Icon
                    name="PartyCelebrateSolid"
                    color="$iconSuccess"
                    w={15}
                    h={15}
                  />
                  <SizableText size="$bodyMdMedium" color="$textSuccess">
                    {intl.formatMessage({
                      id: isExternalAccount
                        ? ETranslations.wallet_zero_network_fee_with_onekey_wallet__desc
                        : ETranslations.prime_status_free,
                    })}
                  </SizableText>
                </XStack>
              ) : (
                <NumberSizeableText
                  size="$bodyMdMedium"
                  formatter="value"
                  formatterOptions={{
                    currency: settingsPersistAtom.currencyInfo.symbol,
                  }}
                >
                  {quoteResultForDisplay?.fee?.estimatedFeeFiatValue}
                </NumberSizeableText>
              )
            }
            questionMarkContent={
              <SizableText
                p="$4"
                $gtMd={{
                  size: '$bodyMd',
                }}
              >
                {intl.formatMessage({
                  id: ETranslations.swap_review_network_cost_popover_content,
                })}
              </SizableText>
            }
          />
        ) : null}
        {sellTaxPercentage
          ? calculateTaxItem(
              sellTaxPercentage,
              quoteResultForDisplay?.fromTokenInfo,
            )
          : null}
        {buyTaxPercentage
          ? calculateTaxItem(
              buyTaxPercentage,
              quoteResultForDisplay?.toTokenInfo,
            )
          : null}
      </SwapQuoteResultAccordion>
    );
  }
};

export default memo(SwapQuoteResult);
