import type { ReactNode } from 'react';

import { useIntl } from 'react-intl';

import {
  Button,
  Dialog,
  Icon,
  IconButton,
  Popover,
  SizableText,
  Skeleton,
  XStack,
  YStack,
  runAfterActionListClose,
  usePopoverContext,
} from '@onekeyhq/components';
import useFormatDate from '@onekeyhq/kit/src/hooks/useFormatDate';
import { getIssuerLabel } from '@onekeyhq/kit/src/views/Market/MarketDetailV2/components/TokenSelector/StockTokenVariantSelector';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import platformEnv from '@onekeyhq/shared/src/platformEnv';
import { openUrlExternal } from '@onekeyhq/shared/src/utils/openUrlUtils';
import { parseUrl } from '@onekeyhq/shared/src/utils/uriUtils';
import type { IMarketStockTokenCorporateAction } from '@onekeyhq/shared/types/marketV2';

import { getLatestStockSplit, useStockSplitEvents } from './stockSplit';
import {
  getLatestStockTokenDividend,
  useStockTokenCorporateActions,
} from './useStockTokenDividend';

import type { IStockDividendToken } from './useStockTokenDividend';

const DIVIDEND_TITLE = ETranslations.market_stock_event_cash_dividends;
const SPLIT_TITLE = ETranslations.market_stock_event_stock_split;

type ITokenActionQuery = ReturnType<typeof useStockTokenCorporateActions>;

function StockDividendDetail({
  token,
  dividend,
}: {
  token: IStockDividendToken;
  dividend?: IMarketStockTokenCorporateAction;
}) {
  const intl = useIntl();
  const { formatDate } = useFormatDate();
  const paymentDate = dividend?.underlyingEvent.paymentDate;
  const sourceUrl = dividend?.source?.url;
  const sourceSchema = sourceUrl ? parseUrl(sourceUrl)?.urlSchema : undefined;

  return (
    <YStack gap="$3" testID="stock-dividend-detail">
      <SizableText size="$bodyMd" color="$textSubdued" textAlign="center">
        {[token.symbol ?? token.stockId, getIssuerLabel(token.issuer)].join(
          ' · ',
        )}
      </SizableText>
      {dividend ? (
        <YStack gap="$2" bg="$bgSubdued" borderRadius="$3" p="$3">
          {paymentDate ? (
            <>
              <SizableText size="$bodyMdMedium">
                {intl.formatMessage({
                  id: ETranslations.trade_stocks_underlying_asset,
                })}
              </SizableText>
              <DividendDetailRow
                label={ETranslations.market_stock_event_payment_date}
                value={formatDate(paymentDate, { hideTimeForever: true })}
                testID="stock-dividend-payment-date"
              />
            </>
          ) : null}
          <SizableText size="$bodyMdMedium">
            {intl.formatMessage({
              id: ETranslations.trade_stocks_token_details,
            })}
          </SizableText>
          <DividendDetailRow
            label={ETranslations.global_date}
            value={formatDate(dividend.effectiveAt, { hideTimeForever: true })}
            testID="stock-dividend-effective-date"
          />
          <StockTokenAdjustment
            action={dividend}
            testID="stock-dividend-adjustment"
          />
        </YStack>
      ) : (
        <SizableText
          size="$bodyMd"
          color="$textSubdued"
          textAlign="center"
          testID="stock-dividend-detail-empty"
        >
          {intl.formatMessage({ id: ETranslations.global_no_data })}
        </SizableText>
      )}
      {sourceUrl && (sourceSchema === 'https' || sourceSchema === 'http') ? (
        <Button
          testID="stock-dividend-source"
          alignSelf="flex-end"
          size="small"
          variant="tertiary"
          iconAfter="OpenOutline"
          onPress={() => openUrlExternal(sourceUrl)}
        >
          {intl.formatMessage({
            id: ETranslations.market_widget_source__title,
          })}
        </Button>
      ) : null}
    </YStack>
  );
}

function StockTokenAdjustment({
  action,
  testID,
}: {
  action: IMarketStockTokenCorporateAction;
  testID: string;
}) {
  const intl = useIntl();
  const isPriceAdjustment = action.treatment === 'price_adjustment';
  if (!isPriceAdjustment && action.treatment !== 'balance_multiplier') {
    return null;
  }

  const valueKey = isPriceAdjustment ? 'sharesMultiplier' : 'balanceMultiplier';
  const before = action.before?.[valueKey];
  const after = action.after?.[valueKey];
  if (before && after) {
    return (
      <DividendDetailRow
        label={
          isPriceAdjustment
            ? ETranslations.trade_stocks_token_to_share_ratio
            : ETranslations.market_chart_indicator_multiplier__title
        }
        value={`${before} → ${after}`}
        testID={testID}
      />
    );
  }
  return isPriceAdjustment ? (
    <SizableText size="$bodySm" color="$textSubdued" testID={testID}>
      {intl.formatMessage({ id: ETranslations.market_token_price })}
    </SizableText>
  ) : null;
}

function DividendDetailRow({
  label,
  value,
  testID,
}: {
  label: ETranslations;
  value: string;
  testID: string;
}) {
  const intl = useIntl();
  return (
    <XStack justifyContent="space-between" gap="$2" testID={testID}>
      <SizableText size="$bodySm" color="$textSubdued" flexShrink={1}>
        {intl.formatMessage({ id: label })}
      </SizableText>
      <SizableText size="$bodySmMedium" textAlign="right">
        {value}
      </SizableText>
    </XStack>
  );
}

function StockDividendRow({
  token,
  query,
  wallet,
  inPopover,
}: {
  token: IStockDividendToken;
  query: ITokenActionQuery;
  wallet?: boolean;
  inPopover?: boolean;
}) {
  const intl = useIntl();
  const { formatDate } = useFormatDate();
  const dividend = getLatestStockTokenDividend(query.items ?? []);
  return (
    <StockActionSummaryRow
      title={intl.formatMessage({ id: DIVIDEND_TITLE })}
      value={
        dividend && formatDate(dividend.effectiveAt, { hideTimeForever: true })
      }
      loading={query.loading}
      retry={query.failed ? query.retry : undefined}
      detail={
        !wallet || dividend ? (
          <StockDividendDetail token={token} dividend={dividend} />
        ) : undefined
      }
      inPopover={inPopover}
      wallet={wallet}
      testID={wallet ? 'wallet-stock-dividend-summary' : 'stocks-dividend-row'}
      retryTestID="stock-dividend-retry"
    />
  );
}

function StockActionSummaryRow({
  title,
  value,
  loading,
  retry,
  detail,
  inPopover,
  wallet,
  testID,
  retryTestID,
}: {
  title: string;
  value?: string;
  loading: boolean;
  retry?: () => Promise<unknown>;
  detail?: ReactNode;
  inPopover?: boolean;
  wallet?: boolean;
  testID: string;
  retryTestID: string;
}) {
  const intl = useIntl();
  const { closePopover } = usePopoverContext();
  const isStockInfoRow = inPopover && !wallet;
  const canOpen = !loading && !retry && !!detail;
  const open = () => {
    const show = () => {
      Dialog.show({
        title,
        showCancelButton: false,
        onConfirmText: intl.formatMessage({ id: ETranslations.global_got_it }),
        floatingPanelProps: { width: 420 },
        renderContent: detail,
      });
    };
    if (inPopover) {
      void runAfterActionListClose(() => closePopover?.(), show);
    } else {
      show();
    }
  };
  let summary: ReactNode;
  if (loading) {
    summary = <Skeleton h="$4" w="$16" />;
  } else if (retry) {
    summary = (
      <Button
        testID={retryTestID}
        size="small"
        variant="tertiary"
        onPress={() => void retry()}
      >
        {intl.formatMessage({ id: ETranslations.global_retry })}
      </Button>
    );
  } else {
    summary = (
      <XStack alignItems="center" gap="$1.5" flexShrink={1}>
        <SizableText
          size={isStockInfoRow ? '$bodyMdMedium' : '$bodySmMedium'}
          textAlign="right"
          flexShrink={1}
        >
          {value ?? intl.formatMessage({ id: ETranslations.global_no_data })}
        </SizableText>
        {canOpen ? (
          <Icon
            name="ChevronRightSmallOutline"
            size="$4"
            color="$iconSubdued"
          />
        ) : null}
      </XStack>
    );
  }

  return (
    <XStack
      minHeight={inPopover ? '$6' : 44}
      px={inPopover ? undefined : '$3'}
      bg={inPopover ? undefined : '$bgSubdued'}
      borderRadius="$3"
      justifyContent="space-between"
      alignItems="center"
      gap="$2"
      testID={testID}
      role={canOpen ? 'button' : undefined}
      cursor={!platformEnv.isNativeAndroid && canOpen ? 'pointer' : undefined}
      hoverStyle={canOpen ? { opacity: 0.8 } : undefined}
      onPress={canOpen ? open : undefined}
    >
      <SizableText
        size={isStockInfoRow ? '$bodyMd' : '$bodySm'}
        color="$textSubdued"
        flexShrink={1}
      >
        {title}
      </SizableText>
      {summary}
    </XStack>
  );
}

function StockSplitRow({
  token,
  query,
  inPopover,
}: {
  token: IStockDividendToken;
  query: ITokenActionQuery;
  inPopover?: boolean;
}) {
  const intl = useIntl();
  const { formatDate } = useFormatDate();
  const stock = useStockSplitEvents(token.stockId);
  const split = getLatestStockSplit({
    events: stock.events,
    actions: query.items,
  });
  const splitTitle = intl.formatMessage({ id: SPLIT_TITLE });
  const reverse = intl.formatMessage({
    id: ETranslations.market_drawing_reverse__title,
  });
  const title = split?.reverse ? `${splitTitle} (${reverse})` : splitTitle;
  const action = split?.tokenAction;
  const stockDate = split && formatDate(split.date, { hideTimeForever: true });
  const tokenDate =
    action && formatDate(action.effectiveAt, { hideTimeForever: true });
  const sourceUrl = action?.source?.url;
  const schema = sourceUrl ? parseUrl(sourceUrl)?.urlSchema : undefined;
  const retry =
    !split && (stock.failed || query.failed)
      ? () =>
          Promise.all([
            stock.failed && stock.retry(),
            query.failed && query.retry(),
          ])
      : undefined;

  return (
    <StockActionSummaryRow
      title={title}
      value={split && `${split.ratio} · ${stockDate}`}
      loading={stock.loading || query.loading}
      retry={retry}
      inPopover={inPopover}
      testID="stocks-split-row"
      retryTestID="stocks-split-retry"
      detail={
        split && (
          <YStack gap="$3" testID="stock-split-detail">
            <SizableText size="$bodyMd" color="$textSubdued" textAlign="center">
              {`${token.symbol ?? token.stockId} · ${getIssuerLabel(token.issuer)}`}
            </SizableText>
            <YStack gap="$2" bg="$bgSubdued" borderRadius="$3" p="$3">
              <SizableText size="$bodyMdMedium">
                {`${intl.formatMessage({ id: ETranslations.trade_stocks_underlying_asset })} · ${split.ratio}`}
              </SizableText>
              <DividendDetailRow
                label={ETranslations.global_date}
                value={stockDate ?? ''}
                testID="stock-split-underlying-date"
              />
              <SizableText size="$bodyMdMedium">
                {intl.formatMessage({
                  id: ETranslations.trade_stocks_token_details,
                })}
              </SizableText>
              {action && tokenDate ? (
                <DividendDetailRow
                  label={ETranslations.global_date}
                  value={tokenDate}
                  testID="stock-split-effective-date"
                />
              ) : (
                <SizableText
                  size="$bodySm"
                  color="$textSubdued"
                  testID="stock-split-token-empty"
                >
                  {intl.formatMessage({
                    id: query.failed
                      ? ETranslations.global_unknown_error
                      : ETranslations.global_no_data,
                  })}
                </SizableText>
              )}
              {action ? (
                <StockTokenAdjustment
                  action={action}
                  testID="stock-split-adjustment"
                />
              ) : null}
            </YStack>
            {sourceUrl && (schema === 'https' || schema === 'http') ? (
              <Button
                testID="stock-split-source"
                alignSelf="flex-end"
                size="small"
                variant="tertiary"
                iconAfter="OpenOutline"
                onPress={() => openUrlExternal(sourceUrl)}
              >
                {intl.formatMessage({
                  id: ETranslations.market_widget_source__title,
                })}
              </Button>
            ) : null}
          </YStack>
        )
      }
    />
  );
}

export function StockTokenCorporateActionRows({
  token,
  inPopover,
}: {
  token: IStockDividendToken;
  inPopover?: boolean;
}) {
  const query = useStockTokenCorporateActions(token);
  return (
    <>
      <StockDividendRow token={token} query={query} inPopover={inPopover} />
      <StockSplitRow token={token} query={query} inPopover={inPopover} />
    </>
  );
}

function WalletStockDividendContent({ token }: { token: IStockDividendToken }) {
  const query = useStockTokenCorporateActions(token);
  return (
    <YStack p="$3">
      <StockDividendRow token={token} query={query} wallet inPopover />
    </YStack>
  );
}

export function WalletStockDividendPopover({
  token,
}: {
  token: IStockDividendToken;
}) {
  const intl = useIntl();
  const title = intl.formatMessage({ id: DIVIDEND_TITLE });
  return (
    <Popover
      title={title}
      showHeader={false}
      placement="bottom-start"
      nativePresentation={platformEnv.isNativeAndroid ? 'sheet' : 'anchored'}
      floatingPanelProps={{ minWidth: 250 }}
      renderTrigger={
        <IconButton
          testID="wallet-stock-dividend-trigger"
          icon="InfoCircleOutline"
          size="small"
          variant="tertiary"
          accessibilityLabel={title}
        />
      }
      renderContent={<WalletStockDividendContent token={token} />}
    />
  );
}
