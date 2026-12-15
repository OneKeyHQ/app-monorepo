import { memo, useCallback, useMemo } from 'react';

import { useIntl } from 'react-intl';
import { I18nManager } from 'react-native';

import type { ColorTokens } from '@onekeyhq/components';
import {
  Accordion,
  Badge,
  Button,
  Icon,
  IconButton,
  NATIVE_HIT_SLOP,
  NumberSizeableText,
  Popover,
  SizableText,
  Spinner,
  Stack,
  View,
  XStack,
  YStack,
  useClipboard,
} from '@onekeyhq/components';
import {
  ANIMATE_ONLY_OPACITY,
  ANIMATE_ONLY_TRANSFORM,
} from '@onekeyhq/components/src/utils/animationConstants';
import type { IUnsignedTxPro } from '@onekeyhq/core/src/types';
import { useSettingsPersistAtom } from '@onekeyhq/kit-bg/src/states/jotai/atoms';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import accountUtils from '@onekeyhq/shared/src/utils/accountUtils';
import approvalUtils from '@onekeyhq/shared/src/utils/approvalUtils';
import type { IAddressInfo } from '@onekeyhq/shared/types/address';
import {
  ERevokeTxStatus,
  type IRevokeTxStatus,
} from '@onekeyhq/shared/types/approval';
import type { IToken } from '@onekeyhq/shared/types/token';

import backgroundApiProxy from '../../../background/instance/backgroundApiProxy';
import { Token } from '../../../components/Token';
import { usePromiseResult } from '../../../hooks/usePromiseResult';
import { useReceiveToken } from '../../../hooks/useReceiveToken';
import { openTransactionDetailsUrl } from '../../../utils/explorerUtils';
import { ApprovalManagementTestIDs } from '../testIDs';

import type { IntlShape } from 'react-intl';

const viewTxHitSlop = NATIVE_HIT_SLOP && {
  ...NATIVE_HIT_SLOP,
  [I18nManager.isRTL ? 'left' : 'right']: 0,
};
const copyTxHitSlop = NATIVE_HIT_SLOP && {
  ...NATIVE_HIT_SLOP,
  [I18nManager.isRTL ? 'right' : 'left']: 0,
};

type IProps = {
  unsignedTx: IUnsignedTxPro;
  revokeTxsStatusMap: Record<string, IRevokeTxStatus>;
  contractMap: Record<string, IAddressInfo>;
};

function getRevokeStatusLabel({
  intl,
  status,
}: {
  intl: IntlShape;
  status: ERevokeTxStatus;
}) {
  switch (status) {
    case ERevokeTxStatus.Processing:
      return intl.formatMessage({
        id: ETranslations.approval_bulk_revoke_status_processing,
      });
    case ERevokeTxStatus.Succeeded:
      return intl.formatMessage({
        id: ETranslations.wallet_approval_bulk_revoke_status_succeeded,
      });
    case ERevokeTxStatus.Pending:
      return intl.formatMessage({
        id: ETranslations.global_pending,
      });
    case ERevokeTxStatus.Paused:
      return intl.formatMessage({
        id: ETranslations.wallet_approval_bulk_revoke_status_paused,
      });
    case ERevokeTxStatus.Skipped:
      return intl.formatMessage({
        id: ETranslations.wallet_approval_bulk_revoke_status_skipped,
      });
    case ERevokeTxStatus.Failed:
      return intl.formatMessage({
        id: ETranslations.wallet_approval_bulk_revoke_status_failed,
      });
    default:
      return '';
  }
}

function RevokeStatusIcon(props: { status: IRevokeTxStatus }) {
  const { status } = props;

  let iconColor: ColorTokens = '$icon';

  if (status.status === ERevokeTxStatus.Processing) {
    return <Spinner size="small" />;
  }

  if (status.status === ERevokeTxStatus.Succeeded) {
    iconColor = '$iconSuccess';
  } else if (
    status.status === ERevokeTxStatus.Pending ||
    status.status === ERevokeTxStatus.Paused
  ) {
    iconColor = '$iconCaution';
  } else if (status.status === ERevokeTxStatus.Skipped) {
    iconColor = '$iconInfo';
  } else if (status.status === ERevokeTxStatus.Failed) {
    iconColor = '$iconCritical';
  }

  return <Stack width="$2" height="$2" bg={iconColor} borderRadius="$full" />;
}

function BulkRevokeItem(props: IProps) {
  const { unsignedTx, revokeTxsStatusMap, contractMap } = props;

  const intl = useIntl();

  const { copyText } = useClipboard();

  const approveInfo = unsignedTx.approveInfo;

  const { handleOnReceive } = useReceiveToken({
    accountId: unsignedTx.accountId ?? '',
    networkId: unsignedTx.networkId ?? '',
    walletId: accountUtils.getWalletIdFromAccountId({
      accountId: unsignedTx.accountId ?? '',
    }),
    indexedAccountId: unsignedTx.indexedAccountId ?? '',
  });

  const { result: nativeToken } = usePromiseResult(async () => {
    return backgroundApiProxy.serviceToken.getNativeToken({
      accountId: '',
      networkId: unsignedTx.networkId ?? '',
    });
  }, [unsignedTx.networkId]);

  const handleFillUp = useCallback(
    (token: IToken) => {
      void handleOnReceive({
        token,
        source: 'approval',
      });
    },
    [handleOnReceive],
  );

  const contract = contractMap[
    approvalUtils.buildContractMapKey({
      networkId: unsignedTx?.networkId ?? '',
      contractAddress: approveInfo?.spender ?? '',
    })
  ] ?? {
    label: intl.formatMessage({ id: ETranslations.global_unknown }),
    icon: 'Document2Outline',
  };

  const status = useMemo(() => {
    return (
      revokeTxsStatusMap[unsignedTx.uuid ?? ''] ?? {
        status: ERevokeTxStatus.Pending,
      }
    );
  }, [revokeTxsStatusMap, unsignedTx.uuid]);

  const [settings] = useSettingsPersistAtom();

  const renderRevokeStatus = useCallback(() => {
    return (
      <YStack flex={1} justifyContent="flex-end">
        {status.status === ERevokeTxStatus.Succeeded ? (
          <XStack alignItems="center" gap="$1" justifyContent="flex-end">
            <NumberSizeableText
              size="$bodyMdMedium"
              formatter="balance"
              formatterOptions={{
                tokenSymbol: status.feeSymbol,
              }}
              numberOfLines={1}
            >
              {status.feeBalance ?? '-'}
            </NumberSizeableText>
            <SizableText size="$bodyMdMedium">
              (
              <NumberSizeableText
                size="$bodyMdMedium"
                formatter="value"
                formatterOptions={{
                  currency: settings.currencyInfo.symbol,
                }}
                numberOfLines={1}
              >
                {status.feeFiat ?? '-'}
              </NumberSizeableText>
              )
            </SizableText>
          </XStack>
        ) : null}
        <XStack alignItems="center" gap="$2" justifyContent="flex-end">
          <RevokeStatusIcon status={status} />
          <SizableText size="$bodyMd" color="$text">
            {getRevokeStatusLabel({
              intl,
              status: status.status,
            })}
          </SizableText>
          {status.skippedReason ? (
            <Popover
              title={intl.formatMessage({
                id:
                  status.status === ERevokeTxStatus.Failed
                    ? ETranslations.wallet_approval_bulk_revoke_status_failed_reason_description
                    : ETranslations.approval_bulk_revoke_status_paused_reason_description,
              })}
              renderTrigger={
                <IconButton
                  testID={ApprovalManagementTestIDs.bulkRevokeInfoBtn}
                  size="small"
                  color="$iconSubdued"
                  icon="InfoCircleOutline"
                  variant="tertiary"
                />
              }
              renderContent={({ closePopover }) => (
                <XStack p="$5" alignItems="center" gap="$1" flex={1}>
                  <SizableText size="$bodyLg" flex={1}>
                    {status.skippedReason}
                  </SizableText>
                  {status.isInsufficientFunds && nativeToken ? (
                    <Button
                      testID={ApprovalManagementTestIDs.bulkRevokeFillUpBtn}
                      variant="tertiary"
                      size="large"
                      color="$textInfo"
                      onPress={() => {
                        handleFillUp(nativeToken);
                        closePopover();
                      }}
                    >
                      {intl.formatMessage({ id: ETranslations.global_fill_up })}
                    </Button>
                  ) : null}
                </XStack>
              )}
            />
          ) : null}
        </XStack>
      </YStack>
    );
  }, [status, settings.currencyInfo.symbol, intl, nativeToken, handleFillUp]);

  if (!approveInfo) {
    return null;
  }

  return (
    <Accordion.Item value={unsignedTx.uuid ?? ''}>
      <Accordion.Trigger
        flexDirection="row"
        justifyContent="space-between"
        borderTopWidth={0}
        borderLeftWidth={0}
        borderRightWidth={0}
        borderColor="$neutral3"
        px="$5"
        py="$3"
      >
        {({ open }: { open: boolean }) => (
          <XStack alignItems="center" gap="$3" flex={1}>
            <View
              transition="quick"
              animateOnly={ANIMATE_ONLY_TRANSFORM}
              rotate={open ? '180deg' : '0deg'}
              transformOrigin="center"
            >
              <Icon
                name="ChevronDownSmallOutline"
                color="$iconSubdued"
                size="$6"
              />
            </View>
            <XStack alignItems="center" gap="$3" flex={1}>
              <Token
                size="md"
                showNetworkIcon
                tokenImageUri={approveInfo.tokenInfo?.logoURI}
                symbol={approveInfo.tokenInfo?.symbol}
                networkId={
                  approveInfo.tokenInfo?.networkId ?? unsignedTx.networkId
                }
              />
              <XStack
                alignItems="center"
                gap="$3"
                flex={1}
                justifyContent="space-between"
              >
                <YStack flex={1} minWidth={0}>
                  <XStack alignItems="center" gap="$1.5" minWidth={0}>
                    <SizableText
                      size="$bodyLgMedium"
                      numberOfLines={1}
                      ellipsizeMode="tail"
                      flexShrink={1}
                      minWidth={0}
                      textAlign="left"
                    >
                      {approveInfo.tokenInfo?.symbol}
                    </SizableText>
                    {approveInfo.permit2Info ? (
                      <Badge
                        badgeSize="sm"
                        bg="$transparent"
                        borderWidth={1}
                        borderColor="$borderSubdued"
                        flexShrink={0}
                      >
                        <Badge.Text>Permit2</Badge.Text>
                      </Badge>
                    ) : null}
                  </XStack>
                  <SizableText
                    size="$bodyMd"
                    color="$textSubdued"
                    numberOfLines={1}
                    flex={1}
                    textAlign="left"
                  >
                    {contract.label}
                  </SizableText>
                </YStack>
                {renderRevokeStatus()}
              </XStack>
            </XStack>
          </XStack>
        )}
      </Accordion.Trigger>
      <Accordion.HeightAnimator transition="quick">
        <Accordion.Content
          transition="quick"
          animateOnly={ANIMATE_ONLY_OPACITY}
          exitStyle={{ opacity: 0 }}
          backgroundColor="$bgSubdued"
          padding="$0"
        >
          <YStack
            gap="$4"
            px="$5"
            py="$5"
            borderBottomWidth={1}
            borderColor="$neutral3"
          >
            <XStack alignItems="flex-start" justifyContent="space-between">
              <SizableText size="$bodyMd" color="$textSubdued">
                {intl.formatMessage({
                  id: ETranslations.global_contract_address,
                })}
              </SizableText>
              <XStack alignItems="center" gap="$2">
                <YStack alignItems="flex-end">
                  <SizableText size="$bodyMdMedium">
                    {contract.label}
                  </SizableText>
                  <SizableText size="$bodyMd" color="$textSubdued">
                    {accountUtils.shortenAddress({
                      address: approveInfo.spender,
                      leadingLength: 8,
                      trailingLength: 6,
                    })}
                  </SizableText>
                </YStack>
                <IconButton
                  testID={ApprovalManagementTestIDs.bulkRevokeCopyContractBtn}
                  title={intl.formatMessage({
                    id: ETranslations.global_copy,
                  })}
                  icon="Copy3Outline"
                  variant="tertiary"
                  size="small"
                  color="$iconSubdued"
                  onPress={() => copyText(approveInfo.spender)}
                />
              </XStack>
            </XStack>
            <XStack alignItems="center" justifyContent="space-between">
              <SizableText size="$bodyMd" color="$textSubdued">
                {intl.formatMessage({
                  id: ETranslations.global_transaction_id,
                })}
              </SizableText>
              {status.txId ? (
                <XStack alignItems="center" gap="$3" justifyContent="flex-end">
                  <SizableText size="$bodyMdMedium">
                    {accountUtils.shortenAddress({
                      address: status.txId,
                      leadingLength: 8,
                      trailingLength: 6,
                    })}
                  </SizableText>
                  <IconButton
                    testID={ApprovalManagementTestIDs.bulkRevokeViewTxBtn}
                    hitSlop={viewTxHitSlop}
                    title={intl.formatMessage({
                      id: ETranslations.global_view_in_blockchain_explorer,
                    })}
                    variant="tertiary"
                    icon="OpenOutline"
                    iconColor="$iconSubdued"
                    size="small"
                    onPress={() =>
                      openTransactionDetailsUrl({
                        networkId: unsignedTx.networkId,
                        txid: status.txId,
                        openInExternal: true,
                      })
                    }
                  />
                  <IconButton
                    testID={ApprovalManagementTestIDs.bulkRevokeCopyTxBtn}
                    hitSlop={copyTxHitSlop}
                    title={intl.formatMessage({
                      id: ETranslations.global_copy,
                    })}
                    icon="Copy3Outline"
                    variant="tertiary"
                    size="small"
                    color="$iconSubdued"
                    onPress={() => copyText(status.txId ?? '')}
                  />
                </XStack>
              ) : (
                <SizableText
                  size="$bodyMdMedium"
                  color="$textSubdued"
                  textAlign="right"
                >
                  -
                </SizableText>
              )}
            </XStack>
          </YStack>
        </Accordion.Content>
      </Accordion.HeightAnimator>
    </Accordion.Item>
  );
}

export default memo(BulkRevokeItem);
