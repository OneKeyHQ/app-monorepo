import { memo, useCallback, useRef } from 'react';

import { useIntl } from 'react-intl';

import {
  Badge,
  Button,
  Icon,
  Popover,
  SegmentControl,
  SizableText,
  Stack,
  Toast,
  XStack,
  YStack,
} from '@onekeyhq/components';
import type { IOneKeyError } from '@onekeyhq/shared/src/errors/types/errorTypes';
import errorToastUtils from '@onekeyhq/shared/src/errors/utils/errorToastUtils';
import {
  EAppEventBusNames,
  appEventBus,
} from '@onekeyhq/shared/src/eventBus/appEventBus';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import { defaultLogger } from '@onekeyhq/shared/src/logger/logger';
import { EModalRoutes } from '@onekeyhq/shared/src/routes';
import { EModalApprovalManagementRoutes } from '@onekeyhq/shared/src/routes/approvalManagement';
import accountUtils from '@onekeyhq/shared/src/utils/accountUtils';
import type { IEip7702Delegation } from '@onekeyhq/shared/types/approval';

import backgroundApiProxy from '../../background/instance/backgroundApiProxy';
import useAppNavigation from '../../hooks/useAppNavigation';
import { useIsMounted } from '../../hooks/useIsMounted';
import { ListItem } from '../ListItem';
import { NetworkAvatar } from '../NetworkAvatar';
import { Token } from '../Token';

import ContractAddressView from './ContractAddressView';
import ContractNetworkView from './ContractNetworkView';

export enum EApprovalListType {
  TokenApprovals = 'token',
  Eip7702 = 'eip7702',
}

export function ApprovalTypeSegment({
  value,
  onChange,
  delegations,
  fullWidth,
}: {
  value: EApprovalListType;
  onChange: (value: EApprovalListType) => void;
  delegations: IEip7702Delegation[];
  fullWidth?: boolean;
}) {
  const intl = useIntl();
  const hasRisk = delegations.some((d) => !!d.riskReason);
  return (
    <SegmentControl
      fullWidth={fullWidth}
      value={value}
      onChange={(v) => onChange(v as EApprovalListType)}
      options={[
        {
          label: intl.formatMessage({
            id: ETranslations.approval__token_approvals__title,
          }),
          value: EApprovalListType.TokenApprovals,
          testID: 'approval-list-type-token',
        },
        {
          // Full width (iOS): the text is centered and the dot hangs off it.
          // Content-sized (desktop): the dot sits inline so the thumb has
          // room for it.
          label: ({ color }) => (
            <XStack justifyContent="center" gap="$1">
              <Stack>
                <SizableText
                  size="$bodyMdMedium"
                  numberOfLines={1}
                  color={color}
                >
                  EIP-7702
                </SizableText>
                {hasRisk && fullWidth ? (
                  <Stack
                    position="absolute"
                    right={-10}
                    top={2}
                    w="$1.5"
                    h="$1.5"
                    borderRadius="$full"
                    bg="$bgCriticalStrong"
                  />
                ) : null}
              </Stack>
              {hasRisk && !fullWidth ? (
                <Stack
                  mt="$1"
                  w="$1.5"
                  h="$1.5"
                  borderRadius="$full"
                  bg="$bgCriticalStrong"
                />
              ) : null}
            </XStack>
          ),
          value: EApprovalListType.Eip7702,
          testID: 'approval-list-type-eip7702',
        },
      ]}
    />
  );
}

function DelegationItem({
  delegation,
  tableLayout,
  onRevoke,
}: {
  delegation: IEip7702Delegation;
  tableLayout?: boolean;
  onRevoke?: (delegation: IEip7702Delegation) => Promise<void>;
}) {
  const intl = useIntl();
  const name =
    delegation.label ||
    intl.formatMessage({ id: ETranslations.global_unknown });

  // The reason sits behind the badge, like token approvals keep theirs on the
  // detail page; the confirm page repeats it as an alert.
  const riskBadge = delegation.riskReason ? (
    <Popover
      placement="top"
      title={intl.formatMessage({ id: ETranslations.global_risk })}
      renderTrigger={
        <Badge badgeSize="sm" badgeType="critical" hitSlop={8}>
          <XStack alignItems="center" gap="$0.5">
            <Badge.Text>
              {intl.formatMessage({ id: ETranslations.global_risk })}
            </Badge.Text>
            <Icon name="InfoCircleOutline" size="$3.5" color="$iconCritical" />
          </XStack>
        </Badge>
      }
      // The mobile sheet header already pads the title, so the body only
      // continues its side and bottom padding; the anchored desktop panel has
      // no header.
      renderContent={
        <YStack px="$5" pb="$5" $gtMd={{ p: '$4' }}>
          <SizableText size="$bodyMd">{delegation.riskReason}</SizableText>
        </YStack>
      }
    />
  ) : null;

  const revokeButton = onRevoke ? (
    <Button
      testID="approval-list-eip7702-revoke-btn"
      size="small"
      disabled={delegation.isPending}
      onPressLoadingEnabled
      onPressDebounce={300}
      hitSlop={{ top: 8, bottom: 8 }}
      variant={delegation.riskReason ? 'destructive' : 'secondary'}
      onPress={() => onRevoke(delegation)}
    >
      {intl.formatMessage({
        id: delegation.isPending
          ? ETranslations.global_pending
          : ETranslations.approval__eip7702_revoke__action,
      })}
    </Button>
  ) : null;

  // Each network holds at most one delegation, so the network leads the row.
  const networkName = (
    <XStack alignItems="center" gap="$1.5">
      <ContractNetworkView
        networkId={delegation.networkId}
        networkStyleProps={{
          size: '$bodyLgMedium',
          color: '$text',
          numberOfLines: 1,
        }}
      />
      {riskBadge}
    </XStack>
  );

  if (tableLayout) {
    return (
      <ListItem userSelect="none" gap="$3" alignItems="center">
        <XStack alignItems="center" gap="$3" flexGrow={1} flexBasis={0}>
          <NetworkAvatar networkId={delegation.networkId} size="$10" />
          {networkName}
        </XStack>
        <YStack flexGrow={2} flexBasis={0} gap="$1">
          <XStack alignItems="center" gap="$2">
            <Token
              isNFT
              size="xs"
              tokenImageUri={delegation.logoURI}
              fallbackIcon="Document2Outline"
            />
            <SizableText size="$bodyMdMedium" numberOfLines={1}>
              {name}
            </SizableText>
            <ContractAddressView
              address={delegation.delegateAddress}
              networkId={delegation.networkId}
              showShortAddress
              fullAddressPopover="address"
              showCopy
              showExternalLink
              addressStyleProps={{ size: '$bodyMd', color: '$textSubdued' }}
            />
          </XStack>
        </YStack>
        <XStack w="$24" jc="flex-end">
          {revokeButton}
        </XStack>
      </ListItem>
    );
  }

  return (
    <ListItem userSelect="none" gap="$3" alignItems="center">
      <NetworkAvatar networkId={delegation.networkId} size="$10" />
      <YStack flex={1} gap="$0.5">
        {networkName}
        {/* Same mono short address as the token approval rows. */}
        <XStack alignItems="center" gap="$1.5">
          <SizableText
            size="$bodyMd"
            color="$textSubdued"
            numberOfLines={1}
            flexShrink={1}
          >
            {`${name} ·`}
          </SizableText>
          <ContractAddressView
            address={delegation.delegateAddress}
            networkId={delegation.networkId}
            showShortAddress
            fullAddressPopover="addressWithActions"
            showCopy
            showExternalLink
            addressStyleProps={{ size: '$bodyMd', color: '$textSubdued' }}
          />
        </XStack>
      </YStack>
      {revokeButton}
    </ListItem>
  );
}

function HeaderLabel({ label }: { label: string }) {
  return (
    <SizableText size="$bodyMdMedium" color="$textSubdued" userSelect="none">
      {label}
    </SizableText>
  );
}

function Eip7702DelegationList({
  delegations,
  tableLayout,
  revokeDisabled,
}: {
  delegations: IEip7702Delegation[];
  tableLayout?: boolean;
  // Watch-only wallets can see delegations but cannot revoke them.
  revokeDisabled?: boolean;
}) {
  const intl = useIntl();
  const navigation = useAppNavigation();

  const isMounted = useIsMounted();
  const preparing = useRef(false);
  const handleRevoke = useCallback(
    async (delegation: IEip7702Delegation) => {
      if (preparing.current) return;
      preparing.current = true;
      try {
        const { networkId } = delegation;
        const unsignedTx =
          await backgroundApiProxy.serviceApproval.buildRevokeDelegationTx(
            delegation,
          );
        if (!isMounted.current) return;
        defaultLogger.approval.revokeSuggestion.revokeDelegation({
          networkId,
          stage: 'review',
        });
        navigation.pushModal(EModalRoutes.ApprovalManagementModal, {
          screen: EModalApprovalManagementRoutes.TxConfirm,
          params: {
            networkId: delegation.networkId,
            accountId: delegation.accountId,
            unsignedTxs: [unsignedTx],
            onCancel: () =>
              defaultLogger.approval.revokeSuggestion.revokeDelegation({
                networkId,
                stage: 'cancel',
              }),
            onSuccess: () => {
              defaultLogger.approval.revokeSuggestion.revokeDelegation({
                networkId,
                stage: 'broadcast',
              });
              appEventBus.emit(
                EAppEventBusNames.RefreshApprovalList,
                undefined,
              );
            },
          },
        });
      } catch (error) {
        if (errorToastUtils.wasAutoToastShown(error)) return;
        const key = (error as IOneKeyError | undefined)?.key;
        Toast.error({
          title: intl.formatMessage({
            id:
              key && intl.messages[key]
                ? key
                : ETranslations.global_an_error_occurred_desc,
          }),
        });
      } finally {
        preparing.current = false;
      }
    },
    [navigation, intl, isMounted],
  );

  return (
    <YStack pb="$5">
      {tableLayout ? (
        <ListItem>
          <Stack flexGrow={1} flexBasis={0}>
            <HeaderLabel
              label={intl.formatMessage({ id: ETranslations.network__network })}
            />
          </Stack>
          <Stack flexGrow={2} flexBasis={0}>
            <HeaderLabel
              label={intl.formatMessage({
                id: ETranslations.approval__eip7702_delegated_to__title,
              })}
            />
          </Stack>
          <Stack w="$24" />
        </ListItem>
      ) : null}
      {delegations.map((delegation) => (
        <DelegationItem
          key={`${delegation.networkId}_${delegation.delegateAddress}`}
          delegation={delegation}
          tableLayout={tableLayout}
          onRevoke={
            revokeDisabled ||
            !(
              accountUtils.isHdAccount(delegation) ||
              accountUtils.isImportedAccount(delegation) ||
              accountUtils.isHwAccount(delegation)
            )
              ? undefined
              : handleRevoke
          }
        />
      ))}
    </YStack>
  );
}

export default memo(Eip7702DelegationList);
