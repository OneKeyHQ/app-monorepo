import { useCallback, useState } from 'react';

import { useIntl } from 'react-intl';

import {
  Dialog,
  Icon,
  IconButton,
  Popover,
  SizableText,
  XStack,
  YStack,
  runAfterActionListClose,
  useDialogInstance,
  usePopoverContext,
} from '@onekeyhq/components';
import useFormatDate from '@onekeyhq/kit/src/hooks/useFormatDate';
import { getIssuerLabel } from '@onekeyhq/kit/src/utils/stockIssuerLabel';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import platformEnv from '@onekeyhq/shared/src/platformEnv';
import { openUrlExternal } from '@onekeyhq/shared/src/utils/openUrlUtils';

import {
  getVerifiedStockDividend,
  getVerifiedStockMultiplierChange,
  isNonDividendMultiplierChange,
} from './multiplierChange';

import type {
  IStockCorporateActionToken,
  IVerifiedStockMultiplierChange,
} from './multiplierChange';
import type { IntlShape } from 'react-intl';

const PRESSABLE_HOVER_STYLE = { opacity: 0.8 } as const;

function DetailRow({
  label,
  value,
  testID,
}: {
  label: string;
  value: string;
  testID: string;
}) {
  return (
    <XStack
      alignItems="center"
      justifyContent="space-between"
      gap="$3"
      testID={testID}
    >
      <SizableText size="$bodyMd" color="$textSubdued" flexShrink={1}>
        {label}
      </SizableText>
      <SizableText size="$bodyMdMedium" color="$text" textAlign="right">
        {value}
      </SizableText>
    </XStack>
  );
}

function formatSplitHeading(
  intl: IntlShape,
  change: Extract<
    IVerifiedStockMultiplierChange,
    { type: 'split' | 'reverse_split' }
  >,
) {
  const { numerator, denominator } = change.splitRatio;
  return intl.formatMessage(
    {
      id:
        change.type === 'reverse_split'
          ? ETranslations.stock_reverse_split_ratio__title
          : ETranslations.stock_split_ratio__title,
    },
    { numerator, denominator },
  );
}

function getActionNote(
  intl: IntlShape,
  change: IVerifiedStockMultiplierChange,
) {
  if (change.type === 'dividend') {
    return intl.formatMessage({
      id:
        change.adjustment === 'price'
          ? ETranslations.stock_dividend_in_token_price_no_cash__desc
          : ETranslations.stock_dividend_in_balance_no_cash__desc,
    });
  }
  if (change.adjustment === 'price') {
    return intl.formatMessage({
      id: ETranslations.stock_corporate_action_in_token_price__desc,
    });
  }
  return intl.formatMessage(
    {
      id:
        change.type === 'reverse_split'
          ? ETranslations.stock_reverse_split_amount_change__desc
          : ETranslations.stock_split_amount_change__desc,
    },
    { factor: change.impactFactor },
  );
}

function StockCorporateActionDialogContent({
  token,
  change,
  onBack,
}: {
  token: IStockCorporateActionToken;
  change?: IVerifiedStockMultiplierChange;
  onBack?: () => void;
}) {
  const intl = useIntl();
  const { formatDate } = useFormatDate();
  const dialog = useDialogInstance();
  const handleBack = useCallback(() => {
    if (!onBack) return;
    void runAfterActionListClose(() => dialog.close(), onBack);
  }, [dialog, onBack]);

  const subtitle = [
    token.symbol ?? token.stockId,
    getIssuerLabel(token.issuer),
  ].join(' · ');
  const sourceUrl = change?.sourceUrl;

  return (
    <YStack gap="$4" testID="stock-corporate-action-dialog">
      <YStack gap="$1" alignItems="center">
        {onBack ? (
          <IconButton
            testID="stock-action-back"
            icon="ChevronLeftOutline"
            size="small"
            variant="tertiary"
            accessibilityLabel={intl.formatMessage({
              id: ETranslations.global_back,
            })}
            position="absolute"
            left={0}
            top={0}
            zIndex={1}
            onPress={handleBack}
          />
        ) : null}
        <SizableText size="$headingSm" color="$text" textAlign="center">
          {intl.formatMessage({
            id: ETranslations.stock_dividends_splits__title,
          })}
        </SizableText>
        <SizableText
          size="$bodySm"
          color="$textSubdued"
          textAlign="center"
          testID="stock-action-subtitle"
        >
          {subtitle}
        </SizableText>
      </YStack>

      {change ? (
        <YStack
          gap="$2.5"
          bg="$bgSubdued"
          borderRadius="$3"
          p="$3.5"
          testID="stock-action-card"
        >
          <SizableText
            size="$bodyMdMedium"
            color="$text"
            testID="stock-action-card-title"
          >
            {change.type === 'dividend'
              ? intl.formatMessage({ id: ETranslations.stock_dividend__title })
              : formatSplitHeading(intl, change)}
          </SizableText>
          <DetailRow
            label={intl.formatMessage({
              id: ETranslations.stock_corporate_action_effective_on_token__title,
            })}
            value={formatDate(change.effectiveAt, { hideTimeForever: true })}
            testID="stock-action-effective-date"
          />
          {change.type === 'dividend' ? (
            <DetailRow
              label={intl.formatMessage({
                id: ETranslations.stock_dividend_pay_date__title,
              })}
              value={formatDate(change.stockPayDate, { hideTimeForever: true })}
              testID="stock-action-pay-date"
            />
          ) : null}
          {change.before && change.after ? (
            <DetailRow
              label={intl.formatMessage({
                id:
                  change.adjustment === 'price'
                    ? ETranslations.trade_stocks_token_to_share_ratio
                    : ETranslations.market_chart_indicator_multiplier__title,
              })}
              value={`${change.before} → ${change.after}`}
              testID="stock-action-multiplier"
            />
          ) : null}
        </YStack>
      ) : (
        <YStack
          bg="$bgSubdued"
          borderRadius="$3"
          px="$3.5"
          py="$6"
          alignItems="center"
          testID="stock-action-empty"
        >
          <SizableText size="$bodyMd" color="$textSubdued" textAlign="center">
            {intl.formatMessage({
              id: ETranslations.stock_dividend_no_verified_info__desc,
            })}
          </SizableText>
        </YStack>
      )}

      {change ? (
        <XStack alignItems="center" justifyContent="space-between" gap="$3">
          <SizableText
            size="$bodySm"
            color="$textSubdued"
            flex={1}
            testID="stock-action-note"
          >
            {getActionNote(intl, change)}
          </SizableText>
          {sourceUrl ? (
            <XStack
              alignItems="center"
              gap="$0.5"
              flexShrink={0}
              hitSlop={8}
              role="link"
              testID="stock-action-source"
              cursor={!platformEnv.isNativeAndroid ? 'pointer' : undefined}
              hoverStyle={PRESSABLE_HOVER_STYLE}
              onPress={() => openUrlExternal(sourceUrl)}
            >
              <SizableText size="$bodySmMedium" color="$text">
                {intl.formatMessage({
                  id: ETranslations.market_widget_source__title,
                })}
              </SizableText>
              <Icon name="OpenOutline" size="$3.5" color="$icon" />
            </XStack>
          ) : null}
        </XStack>
      ) : null}
    </YStack>
  );
}

function showStockCorporateActionDialog({
  intl,
  token,
  change,
  onBack,
}: {
  intl: IntlShape;
  token: IStockCorporateActionToken;
  change?: IVerifiedStockMultiplierChange;
  // Reopens the popover the dialog was opened from.
  onBack?: () => void;
}) {
  Dialog.show({
    showHeader: false,
    showCancelButton: false,
    onConfirmText: intl.formatMessage({ id: ETranslations.global_got_it }),
    contentContainerProps: {
      pt: '$6',
    },
    floatingPanelProps: {
      width: 420,
      borderRadius: '$5',
    },
    renderContent: (
      <StockCorporateActionDialogContent
        token={token}
        change={change}
        onBack={onBack}
      />
    ),
  });
}

export function StockTokenCorporateActionRow({
  token,
  inPopover,
  reopenPopover,
}: {
  token: IStockCorporateActionToken;
  inPopover?: boolean;
  reopenPopover?: () => void;
}) {
  const intl = useIntl();
  const { formatDate } = useFormatDate();
  const { closePopover } = usePopoverContext();
  const change = getVerifiedStockMultiplierChange(token.latestMultiplierChange);

  let summaryText = intl.formatMessage({
    id: ETranslations.stock_dividend_no_verified_info__desc,
  });
  if (change?.type === 'dividend') {
    summaryText = `${intl.formatMessage({
      id: ETranslations.stock_dividend__title,
    })} · ${formatDate(change.effectiveAt, { hideTimeForever: true })}`;
  } else if (change) {
    summaryText = formatSplitHeading(intl, change);
  }

  const handleOpen = useCallback(() => {
    const show = () =>
      showStockCorporateActionDialog({
        intl,
        token,
        change,
        onBack: inPopover ? reopenPopover : undefined,
      });
    if (inPopover) {
      void runAfterActionListClose(() => closePopover?.(), show);
    } else {
      show();
    }
  }, [change, closePopover, inPopover, intl, reopenPopover, token]);

  return (
    <XStack
      minHeight={inPopover ? 20 : 44}
      px={inPopover ? undefined : '$3'}
      py={inPopover ? undefined : '$3'}
      bg={inPopover ? undefined : '$bgSubdued'}
      borderRadius={inPopover ? undefined : '$3'}
      alignItems="center"
      justifyContent="space-between"
      gap={inPopover ? '$2' : '$3'}
      testID="stocks-corporate-actions-row"
      role="button"
      cursor={!platformEnv.isNativeAndroid ? 'pointer' : undefined}
      hoverStyle={PRESSABLE_HOVER_STYLE}
      onPress={handleOpen}
    >
      <SizableText
        size={inPopover ? '$bodyMd' : '$bodySm'}
        color="$textSubdued"
        flexShrink={0}
      >
        {intl.formatMessage({
          id: ETranslations.stock_dividends_splits__title,
        })}
      </SizableText>
      <XStack
        flex={1}
        minWidth={0}
        alignItems="center"
        justifyContent="flex-end"
        gap="$1"
      >
        <SizableText
          size="$bodyMdMedium"
          color={change ? '$text' : '$textSubdued'}
          textAlign="right"
          numberOfLines={1}
          flexShrink={1}
        >
          {summaryText}
        </SizableText>
        <Icon name="ChevronRightSmallOutline" size="$4" color="$iconSubdued" />
      </XStack>
    </XStack>
  );
}

function WalletStockDividendContent({
  token,
  reopenPopover,
}: {
  token: IStockCorporateActionToken;
  reopenPopover: () => void;
}) {
  const intl = useIntl();
  const { formatDate } = useFormatDate();
  const { closePopover } = usePopoverContext();
  const dividend = getVerifiedStockDividend(token.latestMultiplierChange);

  const handleOpenDetails = useCallback(() => {
    if (!dividend) return;
    void runAfterActionListClose(
      () => closePopover?.(),
      () =>
        showStockCorporateActionDialog({
          intl,
          token,
          change: dividend,
          onBack: reopenPopover,
        }),
    );
  }, [closePopover, dividend, intl, reopenPopover, token]);

  if (!dividend) {
    return (
      <XStack
        px="$4"
        py="$3.5"
        alignItems="center"
        justifyContent="space-between"
        gap="$2"
        testID="wallet-stock-dividend-empty"
      >
        <SizableText size="$bodyMdMedium" color="$text" flexShrink={0}>
          {intl.formatMessage({
            id: ETranslations.stock_latest_dividend__title,
          })}
        </SizableText>
        <SizableText
          size="$bodyMd"
          color="$textSubdued"
          textAlign="right"
          flexShrink={1}
        >
          {intl.formatMessage({
            id: ETranslations.stock_dividend_no_verified_info__desc,
          })}
        </SizableText>
      </XStack>
    );
  }

  return (
    <YStack px="$4" py="$3.5" gap="$2" testID="wallet-stock-dividend-summary">
      <XStack alignItems="center" justifyContent="space-between" gap="$2">
        <SizableText size="$bodyMdMedium" color="$text" flexShrink={0}>
          {intl.formatMessage({
            id: ETranslations.stock_latest_dividend__title,
          })}
        </SizableText>
        <SizableText
          size="$bodyMdMedium"
          color="$text"
          textAlign="right"
          testID="wallet-stock-dividend-date"
        >
          {formatDate(dividend.effectiveAt, { hideTimeForever: true })}
        </SizableText>
      </XStack>
      <XStack alignItems="center" justifyContent="space-between" gap="$2">
        <SizableText
          size="$bodySm"
          color="$textSubdued"
          flexShrink={1}
          testID="wallet-stock-dividend-treatment"
        >
          {intl.formatMessage({
            id:
              dividend.adjustment === 'price'
                ? ETranslations.stock_corporate_action_in_token_price__desc
                : ETranslations.stock_corporate_action_in_balance__desc,
          })}
        </SizableText>
        <XStack
          alignItems="center"
          gap="$0.5"
          flexShrink={0}
          hitSlop={8}
          role="button"
          testID="wallet-stock-dividend-details"
          cursor={!platformEnv.isNativeAndroid ? 'pointer' : undefined}
          hoverStyle={PRESSABLE_HOVER_STYLE}
          onPress={handleOpenDetails}
        >
          <SizableText size="$bodySmMedium" color="$text">
            {intl.formatMessage({ id: ETranslations.global_details })}
          </SizableText>
          <Icon name="ChevronRightSmallOutline" size="$4" color="$icon" />
        </XStack>
      </XStack>
    </YStack>
  );
}

export function WalletStockDividendPopover({
  token,
}: {
  token: IStockCorporateActionToken;
}) {
  const intl = useIntl();
  const [open, setOpen] = useState(false);
  const reopenPopover = useCallback(() => setOpen(true), []);
  if (isNonDividendMultiplierChange(token.latestMultiplierChange)) {
    return null;
  }
  const title = intl.formatMessage({
    id: ETranslations.stock_latest_dividend__title,
  });
  return (
    <Popover
      open={open}
      onOpenChange={setOpen}
      title={title}
      showHeader={false}
      placement="bottom-start"
      nativePresentation={platformEnv.isNativeAndroid ? 'sheet' : 'anchored'}
      floatingPanelProps={{ width: 280 }}
      renderTrigger={
        <IconButton
          testID="wallet-stock-dividend-trigger"
          icon="InfoCircleOutline"
          size="small"
          variant="tertiary"
          accessibilityLabel={title}
        />
      }
      renderContent={
        <WalletStockDividendContent
          token={token}
          reopenPopover={reopenPopover}
        />
      }
    />
  );
}
