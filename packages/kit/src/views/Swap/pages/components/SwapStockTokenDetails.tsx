// cspell:words tokenholder
import type { ReactNode } from 'react';
import { useCallback } from 'react';

import { useIntl } from 'react-intl';

import {
  Accordion,
  Dialog,
  InteractiveIcon,
  SizableText,
  Skeleton,
  XStack,
  YStack,
  useClipboard,
} from '@onekeyhq/components';
import { ANIMATE_ONLY_OPACITY } from '@onekeyhq/components/src/utils/animationConstants';
import { StockTokenCorporateActionRow } from '@onekeyhq/kit/src/components/StockTokenDividend';
import type { IStockCorporateActionToken } from '@onekeyhq/kit/src/components/StockTokenDividend/multiplierChange';
import { StockTokenProtectionsRow } from '@onekeyhq/kit/src/components/StockTokenProtections';
import { openExplorerAddressUrl } from '@onekeyhq/kit/src/utils/explorerUtils';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import accountUtils from '@onekeyhq/shared/src/utils/accountUtils';
import { openUrlExternal } from '@onekeyhq/shared/src/utils/openUrlUtils';
import type {
  IMarketStockTokenholderProtection,
  IMarketTokenDetail,
} from '@onekeyhq/shared/types/marketV2';

import { SwapTestIDs } from '../../testIDs';

// cspell:words xstock xStocks
const STOCK_ISSUER_NAMES: Record<string, string> = {
  coingecko: 'Ondo',
  ondo: 'Ondo',
  xstock: 'xStocks',
};

const TOKEN_RATIO_FAQ_ITEMS = [
  {
    question: ETranslations.trade_stocks_does_the_ratio_change,
    answer: ETranslations.trade_stocks_ratio_change_explanation,
  },
  {
    question:
      ETranslations.trade_stocks_price_and_amount_display_after_ratio_change,
    answer: ETranslations.trade_stocks_price_adjustment_message,
  },
] as const;

function getStockIssuerName(source?: string) {
  const normalizedSource = source?.trim().toLowerCase();
  if (!normalizedSource) {
    return '--';
  }
  return STOCK_ISSUER_NAMES[normalizedSource] ?? source ?? '--';
}

function TokenDetailRow({
  label,
  labelAction,
  children,
}: {
  label: string;
  labelAction?: ReactNode;
  children: ReactNode;
}) {
  return (
    <XStack
      h={44}
      px="$3"
      py="$3"
      borderRadius="$3"
      bg="$bgSubdued"
      alignItems="center"
      justifyContent="space-between"
      gap="$3"
    >
      <XStack alignItems="center" gap="$1" flexShrink={1}>
        <SizableText size="$bodySm" color="$textSubdued" numberOfLines={1}>
          {label}
        </SizableText>
        {labelAction}
      </XStack>
      {children}
    </XStack>
  );
}

function TokenRatioDialogContent() {
  const intl = useIntl();

  return (
    <YStack gap="$4" testID={SwapTestIDs.stockTokenRatioDialog}>
      <SizableText size="$headingMd" color="$text" textAlign="center">
        {intl.formatMessage({
          id: ETranslations.trade_stocks_token_to_share_ratio,
        })}
      </SizableText>
      <SizableText size="$bodyMd" color="$text">
        {intl.formatMessage({
          id: ETranslations.trade_stocks_token_to_share_ratio_description,
        })}
      </SizableText>
      <Accordion type="multiple" gap="$4">
        {TOKEN_RATIO_FAQ_ITEMS.map(({ question, answer }) => (
          <Accordion.Item key={question} value={question}>
            <Accordion.Trigger
              unstyled
              flexDirection="row"
              alignItems="center"
              justifyContent="space-between"
              borderWidth={0}
              bg="$transparent"
              p={0}
              m={0}
              cursor="pointer"
            >
              {({ open }: { open: boolean }) => (
                <>
                  <SizableText
                    flex={1}
                    textAlign="left"
                    size="$bodyMdMedium"
                    color="$text"
                  >
                    {intl.formatMessage({ id: question })}
                  </SizableText>
                  <SizableText size="$bodyMdMedium" color="$text">
                    {open ? '−' : '+'}
                  </SizableText>
                </>
              )}
            </Accordion.Trigger>
            <Accordion.HeightAnimator transition="quick">
              <Accordion.Content
                unstyled
                p={0}
                pt="$2"
                transition="100ms"
                animateOnly={ANIMATE_ONLY_OPACITY}
                enterStyle={{ opacity: 0 }}
                exitStyle={{ opacity: 0 }}
              >
                <SizableText size="$bodyMd" color="$textSubdued">
                  {intl.formatMessage({ id: answer })}
                </SizableText>
              </Accordion.Content>
            </Accordion.HeightAnimator>
          </Accordion.Item>
        ))}
      </Accordion>
    </YStack>
  );
}

function ContractAddressValue({
  address,
  networkId,
}: {
  address: string;
  networkId?: string;
}) {
  const { copyText } = useClipboard();
  const handleCopy = useCallback(() => {
    copyText(address);
  }, [address, copyText]);
  const handleOpen = useCallback(() => {
    void openExplorerAddressUrl({
      networkId,
      address,
      openInExternal: true,
    });
  }, [address, networkId]);

  return (
    <XStack alignItems="center" gap="$1.5" minWidth={0}>
      <SizableText
        size="$bodyMdMedium"
        color="$text"
        numberOfLines={1}
        flexShrink={1}
      >
        {accountUtils.shortenAddress({
          address,
          leadingLength: 6,
          trailingLength: 6,
        })}
      </SizableText>
      <InteractiveIcon
        testID={SwapTestIDs.stockTokenContractCopy}
        icon="Copy3Outline"
        size="$4"
        onPress={handleCopy}
      />
      <InteractiveIcon
        testID={SwapTestIDs.stockTokenContractOpen}
        icon="OpenOutline"
        size="$4"
        onPress={handleOpen}
      />
    </XStack>
  );
}

export function SwapStockTokenDetails({
  summary = false,
  loading,
  networkId,
  tokenDetail,
  corporateActionToken,
  tokenholderProtections,
}: {
  summary?: boolean;
  loading?: boolean;
  networkId?: string;
  tokenDetail?: IMarketTokenDetail;
  corporateActionToken?: IStockCorporateActionToken;
  tokenholderProtections?: IMarketStockTokenholderProtection[];
}) {
  const intl = useIntl();
  const stock = tokenDetail?.stock;
  const tokenAddress = tokenDetail?.address;
  const issuerName = getStockIssuerName(stock?.source);
  const issuerWebsite = tokenDetail?.extraData?.website;
  const handleOpenIssuerWebsite = useCallback(() => {
    if (issuerWebsite) {
      openUrlExternal(issuerWebsite);
    }
  }, [issuerWebsite]);
  const handleShowRatioInfo = useCallback(() => {
    Dialog.show({
      showHeader: false,
      showCancelButton: false,
      onConfirmText: intl.formatMessage({ id: ETranslations.global_got_it }),
      confirmButtonProps: {
        testID: SwapTestIDs.stockTokenRatioDialogClose,
      },
      contentContainerProps: {
        pt: '$6',
      },
      floatingPanelProps: {
        width: 420,
        borderRadius: '$5',
      },
      renderContent: <TokenRatioDialogContent />,
    });
  }, [intl]);

  if (!loading && (!stock || !tokenAddress)) {
    return null;
  }

  const ratioValue =
    !loading && stock?.tokenToAssetRatio
      ? [stock.tokenToAssetRatio, stock.underlyingAssetTicker]
          .filter(Boolean)
          .join(' ')
      : undefined;

  return (
    <YStack
      mt={summary ? '$0' : '$6'}
      gap="$2.5"
      testID={SwapTestIDs.stockTokenDetails}
    >
      <SizableText size="$bodyMdMedium" color="$text">
        {intl.formatMessage({ id: ETranslations.trade_stocks_token_details })}
      </SizableText>
      <YStack
        gap="$2"
        testID={loading ? SwapTestIDs.stockTokenDetailsLoading : undefined}
      >
        {summary ? null : (
          <TokenDetailRow
            label={intl.formatMessage({
              id: ETranslations.trade_stocks_underlying_asset,
            })}
          >
            {loading ? (
              <Skeleton h="$5" w="$12" />
            ) : (
              <SizableText size="$bodyMdMedium" color="$text" numberOfLines={1}>
                {stock?.underlyingAssetTicker ?? '--'}
              </SizableText>
            )}
          </TokenDetailRow>
        )}
        <TokenDetailRow
          label={intl.formatMessage({
            id: ETranslations.trade_stocks_token_issuer,
          })}
        >
          {loading ? (
            <Skeleton h="$5" w="$16" />
          ) : (
            <XStack alignItems="center" gap="$1.5">
              <SizableText size="$bodyMdMedium" color="$text" numberOfLines={1}>
                {issuerName}
              </SizableText>
              {issuerWebsite ? (
                <InteractiveIcon
                  testID={SwapTestIDs.stockTokenIssuerOpen}
                  icon="OpenOutline"
                  size="$4"
                  onPress={handleOpenIssuerWebsite}
                />
              ) : null}
            </XStack>
          )}
        </TokenDetailRow>
        {!summary && ratioValue ? (
          <TokenDetailRow
            label={intl.formatMessage({
              id: ETranslations.trade_stocks_token_to_share_ratio,
            })}
            labelAction={
              <InteractiveIcon
                testID={SwapTestIDs.stockTokenRatioInfo}
                icon="InfoCircleOutline"
                size="$4"
                onPress={handleShowRatioInfo}
              />
            }
          >
            <SizableText size="$bodyMdMedium" color="$text" numberOfLines={1}>
              {ratioValue}
            </SizableText>
          </TokenDetailRow>
        ) : null}
        <TokenDetailRow
          label={intl.formatMessage({
            id: ETranslations.trade_stocks_contract_address,
          })}
        >
          {loading || !tokenAddress ? (
            <Skeleton h="$5" w="$32" />
          ) : (
            <ContractAddressValue
              address={tokenAddress}
              networkId={networkId}
            />
          )}
        </TokenDetailRow>
        {!loading && tokenholderProtections?.length ? (
          <StockTokenProtectionsRow protections={tokenholderProtections} />
        ) : null}
        {!loading && corporateActionToken ? (
          <StockTokenCorporateActionRow token={corporateActionToken} />
        ) : null}
      </YStack>
    </YStack>
  );
}
