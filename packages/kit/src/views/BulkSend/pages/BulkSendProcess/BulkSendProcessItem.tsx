import { memo, useCallback, useMemo } from 'react';

import BigNumber from 'bignumber.js';
import { useIntl } from 'react-intl';

import type { ColorTokens } from '@onekeyhq/components';
import {
  Button,
  Icon,
  IconButton,
  NumberSizeableText,
  Popover,
  SizableText,
  Spinner,
  Stack,
  XStack,
  YStack,
  useClipboard,
} from '@onekeyhq/components';
import { openTransactionDetailsUrl } from '@onekeyhq/kit/src/utils/explorerUtils';
import { useSettingsPersistAtom } from '@onekeyhq/kit-bg/src/states/jotai/atoms';
import type { ITransferInfo } from '@onekeyhq/kit-bg/src/vaults/types';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import accountUtils from '@onekeyhq/shared/src/utils/accountUtils';
import tokenRebaseUtils from '@onekeyhq/shared/src/utils/tokenRebaseUtils';
import {
  EBulkSendTxStatus,
  type IBulkSendTxStatus,
} from '@onekeyhq/shared/types/bulkSend';
import type { IToken } from '@onekeyhq/shared/types/token';

type IProps = {
  transferInfo: ITransferInfo;
  tokenInfo: Pick<IToken, 'symbol'>;
  status: IBulkSendTxStatus;
  networkId: string;
  tokenPrice?: number;
  /** When the caller already has a formatted valuation for this transfer. */
  formattedFiatAmount?: string;
  /** For a successful signature or a network without a transaction link. */
  successText?: string;
  /** A batch can end before queued transfers start. */
  pendingText?: string;
  compact?: boolean;
  onFillUp?: () => void;
};

function StatusDot({ color }: { color: ColorTokens }) {
  return <Stack width="$2" height="$2" bg={color} borderRadius="$full" />;
}

function BulkSendProcessItem(props: IProps) {
  const {
    transferInfo,
    tokenInfo,
    status,
    networkId,
    tokenPrice,
    formattedFiatAmount,
    successText,
    pendingText,
    compact,
    onFillUp,
  } = props;

  const intl = useIntl();
  const { copyText } = useClipboard();
  const [settings] = useSettingsPersistAtom();

  const shortenedFromAddress = useMemo(
    () =>
      accountUtils.shortenAddress({
        address: transferInfo.from,
        leadingLength: compact ? 4 : 6,
        trailingLength: 4,
      }),
    [compact, transferInfo.from],
  );

  const shortenedToAddress = useMemo(
    () =>
      accountUtils.shortenAddress({
        address: transferInfo.to,
        leadingLength: compact ? 4 : 6,
        trailingLength: 4,
      }),
    [compact, transferInfo.to],
  );

  // Scaled-UI (rebase) tokens: transfers reaching this page carry raw
  // amounts with the snapshot multiplier stamped on tokenInfo at submit;
  // re-derive the display amount for rendering and fiat (price is per
  // display unit). Passthrough for ordinary tokens.
  const displayAmount = useMemo(
    () =>
      tokenRebaseUtils.applyBalanceMultiplier({
        amount: transferInfo.amount,
        balanceMultiplier: tokenRebaseUtils.pickBalanceMultiplier(
          transferInfo.tokenInfo,
        ),
      }) ?? transferInfo.amount,
    [transferInfo.amount, transferInfo.tokenInfo],
  );

  const fiatAmount = useMemo(() => {
    if (!tokenPrice || !displayAmount) return undefined;
    return new BigNumber(displayAmount).times(tokenPrice).toFixed(2);
  }, [tokenPrice, displayAmount]);

  const renderStatusIcon = useCallback(() => {
    switch (status.status) {
      case EBulkSendTxStatus.Processing:
        return <Spinner size="small" color="$iconSubdued" />;
      case EBulkSendTxStatus.Succeeded:
        return <StatusDot color="$iconSuccess" />;
      case EBulkSendTxStatus.Failed:
        return <StatusDot color="$iconCritical" />;
      case EBulkSendTxStatus.Skipped:
        return <StatusDot color="$iconInfo" />;
      case EBulkSendTxStatus.Pending:
      case EBulkSendTxStatus.Paused:
      default:
        return <StatusDot color="$iconCaution" />;
    }
  }, [status.status]);

  const renderStatusText = useCallback(() => {
    switch (status.status) {
      case EBulkSendTxStatus.Processing:
        return (
          <SizableText size="$bodySm" color="$textSubdued">
            {intl.formatMessage({
              id: ETranslations.global_processing,
            })}
          </SizableText>
        );
      case EBulkSendTxStatus.Succeeded:
        if (successText) {
          return (
            <SizableText size="$bodySm" color="$textSubdued">
              {successText}
            </SizableText>
          );
        }
        return (
          <XStack alignItems="center" gap="$1.5" maxWidth="100%">
            <SizableText
              size="$bodySm"
              color="$textSubdued"
              numberOfLines={1}
              flexShrink={1}
            >
              {accountUtils.shortenAddress({
                address: status.txId ?? '',
                leadingLength: compact ? 4 : 8,
                trailingLength: compact ? 4 : 6,
              })}
            </SizableText>
            <IconButton
              testID="bulk-send-render-status-text-icon-btn"
              icon="OpenOutline"
              variant="tertiary"
              size="small"
              iconProps={{ color: '$iconSubdued' }}
              onPress={() =>
                openTransactionDetailsUrl({
                  networkId,
                  txid: status.txId,
                  openInExternal: true,
                })
              }
            />
            <IconButton
              testID="bulk-send-icon-btn"
              icon="Copy3Outline"
              variant="tertiary"
              size="small"
              iconProps={{ color: '$iconSubdued' }}
              onPress={() => copyText(status.txId ?? '')}
            />
          </XStack>
        );
      case EBulkSendTxStatus.Failed:
        return (
          <XStack alignItems="center" gap="$1.5" maxWidth="100%">
            <SizableText
              size="$bodySm"
              color="$textSubdued"
              numberOfLines={1}
              flexShrink={1}
            >
              {intl.formatMessage({
                id: ETranslations.wallet_approval_bulk_revoke_status_failed,
              })}
            </SizableText>
            {status.errorMessage ? (
              <Popover
                title={intl.formatMessage({
                  id: ETranslations.wallet_bulk_send_error_title,
                })}
                renderTrigger={
                  <IconButton
                    testID="bulk-send-icon-btn"
                    size="small"
                    icon="InfoCircleOutline"
                    variant="tertiary"
                    iconProps={{ color: '$iconSubdued' }}
                  />
                }
                renderContent={({ closePopover }) => (
                  <XStack p="$5" alignItems="center" gap="$1" flex={1}>
                    <SizableText size="$bodyLg" flex={1}>
                      {status.errorMessage}
                    </SizableText>
                    {status.isInsufficientFunds && onFillUp ? (
                      <Button
                        testID="bulk-send-btn"
                        variant="tertiary"
                        size="large"
                        color="$textInfo"
                        onPress={() => {
                          onFillUp();
                          closePopover();
                        }}
                      >
                        {intl.formatMessage({
                          id: ETranslations.global_fill_up,
                        })}
                      </Button>
                    ) : null}
                  </XStack>
                )}
              />
            ) : null}
          </XStack>
        );
      case EBulkSendTxStatus.Skipped:
        return (
          <XStack alignItems="center" gap="$1.5" maxWidth="100%">
            <SizableText
              size="$bodySm"
              color="$textSubdued"
              numberOfLines={1}
              flexShrink={1}
            >
              {intl.formatMessage({
                id: ETranslations.wallet_bulk_send_status_skipped,
              })}
            </SizableText>
            {status.errorMessage ? (
              <Popover
                title={intl.formatMessage({
                  id: ETranslations.wallet_bulk_send_status_skipped,
                })}
                renderTrigger={
                  <IconButton
                    testID="bulk-send-icon-btn"
                    size="small"
                    icon="InfoCircleOutline"
                    variant="tertiary"
                    iconProps={{ color: '$iconSubdued' }}
                  />
                }
                renderContent={() => (
                  <XStack p="$5" alignItems="center" gap="$1" flex={1}>
                    <SizableText size="$bodyLg" flex={1}>
                      {status.errorMessage}
                    </SizableText>
                  </XStack>
                )}
              />
            ) : null}
          </XStack>
        );
      case EBulkSendTxStatus.Pending:
      case EBulkSendTxStatus.Paused:
      default:
        return (
          <SizableText size="$bodySm" color="$textSubdued">
            {pendingText ??
              intl.formatMessage({ id: ETranslations.global_pending })}
          </SizableText>
        );
    }
  }, [
    status,
    networkId,
    copyText,
    intl,
    onFillUp,
    successText,
    pendingText,
    compact,
  ]);

  return (
    <XStack
      py="$2.5"
      px="$5"
      $gtMd={{ px: '$0' }}
      justifyContent="space-between"
      alignItems="center"
    >
      {/* Left: sender + receiver */}
      <YStack
        flex={1}
        mr={compact ? '$2' : '$5'}
        justifyContent="center"
        minWidth={0}
      >
        <SizableText
          size={compact ? '$bodyMdMedium' : '$bodyLgMedium'}
          numberOfLines={1}
        >
          {shortenedFromAddress}
        </SizableText>
        <XStack alignItems="center" gap={compact ? '$1' : '$2'}>
          <Icon name="ArrowRightCircleOutline" size="$4" color="$iconSubdued" />
          <SizableText size="$bodyMd" color="$textSubdued" numberOfLines={1}>
            {shortenedToAddress}
          </SizableText>
        </XStack>
      </YStack>

      {/* Right: amount + status */}
      <YStack
        alignItems="flex-end"
        justifyContent="center"
        maxWidth={compact ? '55%' : undefined}
      >
        <XStack
          alignItems="center"
          gap="$1"
          justifyContent="flex-end"
          flexWrap={compact ? 'wrap' : undefined}
          maxWidth={compact ? '100%' : undefined}
        >
          <NumberSizeableText
            maxWidth={compact ? '100%' : undefined}
            size="$bodyMdMedium"
            formatter="balance"
            formatterOptions={{ tokenSymbol: tokenInfo.symbol }}
            numberOfLines={1}
          >
            {displayAmount || '0'}
          </NumberSizeableText>
          {formattedFiatAmount ? (
            <SizableText size="$bodyMd" color="$textSubdued" numberOfLines={1}>
              ({formattedFiatAmount})
            </SizableText>
          ) : null}
          {fiatAmount && !formattedFiatAmount ? (
            <SizableText size="$bodyMd" color="$textSubdued">
              (
              <NumberSizeableText
                size="$bodyMd"
                formatter="value"
                formatterOptions={{
                  currency: settings.currencyInfo.symbol,
                }}
                numberOfLines={1}
              >
                {fiatAmount}
              </NumberSizeableText>
              )
            </SizableText>
          ) : null}
        </XStack>
        <XStack
          alignItems="center"
          gap="$2"
          justifyContent="flex-end"
          minHeight="$7"
          maxWidth={compact ? '100%' : undefined}
        >
          {renderStatusIcon()}
          {renderStatusText()}
        </XStack>
      </YStack>
    </XStack>
  );
}

export default memo(BulkSendProcessItem);
