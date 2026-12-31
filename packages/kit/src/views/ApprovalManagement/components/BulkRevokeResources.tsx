import { Fragment, memo, useCallback } from 'react';
import type { ReactNode } from 'react';

import { useIntl } from 'react-intl';

import {
  DashText,
  Notice,
  NumberSizeableText,
  SizableText,
  Skeleton,
  Switch,
  XStack,
  YStack,
  useMedia,
} from '@onekeyhq/components';
import { useSettingsPersistAtom } from '@onekeyhq/kit-bg/src/states/jotai/atoms';
import { ETranslations } from '@onekeyhq/shared/src/locale';

import { useAccountData } from '../../../hooks/useAccountData';
import { useResourceRentalToggle } from '../../SignatureConfirm/components/SignatureConfirmExtraInfo/ExtraInfoTron/ResourceRental';
import { formatTronResources } from '../../SignatureConfirm/components/SignatureConfirmExtraInfo/ExtraInfoTron/tronResourcesText';
import { ApprovalManagementTestIDs } from '../testIDs';
import { getRevokeGroupFee } from '../utils/bulkRevokeUtils';

import type { IBulkRevokeResourceGroup } from '../hooks/useBulkRevokeResources';

// One line of the confirm page: what it is at the left, dashed when it
// explains itself, and its value at the right.
function ResourceRow({
  label,
  tooltip,
  children,
}: {
  label: string;
  tooltip?: string;
  children: ReactNode;
}) {
  return (
    <XStack
      alignItems="center"
      justifyContent="space-between"
      gap="$4"
      minHeight="$8"
    >
      <DashText
        size="$bodyMd"
        color="$textSubdued"
        dashOverlay
        tooltip={tooltip}
      >
        {label}
      </DashText>
      {children}
    </XStack>
  );
}

function ResourceGroupAccount({
  accountId,
  networkId,
}: Pick<IBulkRevokeResourceGroup, 'accountId' | 'networkId'>) {
  const { account } = useAccountData({ accountId, networkId });
  return (
    <SizableText size="$bodyMdMedium" numberOfLines={1}>
      {account?.name ?? ''}
    </SizableText>
  );
}

function ResourceGroup({
  group,
  isAccountShown,
  isEditable,
  onRentalEnabledChange,
}: {
  group: IBulkRevokeResourceGroup;
  isAccountShown: boolean;
  isEditable: boolean;
  onRentalEnabledChange: (key: string, isEnabled: boolean) => void;
}) {
  const intl = useIntl();
  const { gtMd } = useMedia();
  const [settings] = useSettingsPersistAtom();
  const { key, resourceFee, isRentalEnabled, claimedOriginalFee, shortfall } =
    group;
  const toggleRental = useResourceRentalToggle(
    useCallback(
      (isEnabled: boolean) => onRentalEnabledChange(key, isEnabled),
      [key, onRentalEnabledChange],
    ),
  );

  const rental = resourceFee?.rental;
  const fee = resourceFee
    ? getRevokeGroupFee({ resourceFee, isRentalEnabled, claimedOriginalFee })
    : undefined;
  const skeleton = <Skeleton.BodyMd />;

  return (
    <YStack
      testID={ApprovalManagementTestIDs.bulkRevokeResources}
      bg="$bgSubdued"
      borderRadius="$3"
      px="$4"
      py="$2"
    >
      {isAccountShown ? (
        <XStack minHeight="$8" alignItems="center">
          <ResourceGroupAccount
            accountId={group.accountId}
            networkId={group.networkId}
          />
        </XStack>
      ) : null}
      <ResourceRow
        label={intl.formatMessage({ id: ETranslations.global_resources })}
        tooltip={intl.formatMessage({
          id: ETranslations.global_energy_bandwidth_desc,
        })}
      >
        {resourceFee ? (
          <SizableText size="$bodyMdMedium" textAlign="right" flexShrink={1}>
            {formatTronResources(intl, {
              energy: resourceFee.requiredEnergy,
              bandwidth: resourceFee.requiredBandwidth,
            })}
          </SizableText>
        ) : (
          skeleton
        )}
      </ResourceRow>
      {rental ? (
        <ResourceRow
          label={intl.formatMessage({
            id: ETranslations.wallet_energy_rental_title,
          })}
          tooltip={intl.formatMessage(
            { id: ETranslations.wallet_energy_rental_description },
            {
              price: rental.rentalInfo.resourcePrice.price,
              min: rental.rentalInfo.resourcePrice.minutes,
            },
          )}
        >
          <Switch
            testID={ApprovalManagementTestIDs.bulkRevokeRentalSwitch}
            size={gtMd ? 'small' : 'large'}
            value={isRentalEnabled}
            disabled={!isEditable}
            onChange={toggleRental}
          />
        </ResourceRow>
      ) : null}
      <ResourceRow
        label={intl.formatMessage({ id: ETranslations.global_est_network_fee })}
      >
        {fee ? (
          <XStack
            alignItems="baseline"
            justifyContent="flex-end"
            flexWrap="wrap"
            flexShrink={1}
            gap="$1.5"
          >
            {fee.replaced ? (
              <NumberSizeableText
                size="$bodyMd"
                color="$textSubdued"
                textDecorationLine="line-through"
                textDecorationColor="$textSubdued"
                formatter="balance"
                formatterOptions={{ tokenSymbol: fee.replaced.symbol }}
              >
                {fee.replaced.amount}
              </NumberSizeableText>
            ) : null}
            {fee.amounts.map(({ amount, symbol }, index) => (
              <Fragment key={symbol}>
                {index > 0 ? (
                  <SizableText size="$bodyMdMedium">+</SizableText>
                ) : null}
                <NumberSizeableText
                  size="$bodyMdMedium"
                  formatter="balance"
                  formatterOptions={{ tokenSymbol: symbol }}
                >
                  {amount}
                </NumberSizeableText>
              </Fragment>
            ))}
            <SizableText size="$bodyMd" color="$textSubdued">
              (
              <NumberSizeableText
                size="$bodyMd"
                color="$textSubdued"
                formatter="value"
                formatterOptions={{ currency: settings.currencyInfo.symbol }}
              >
                {fee.fiat}
              </NumberSizeableText>
              )
            </SizableText>
          </XStack>
        ) : (
          skeleton
        )}
      </ResourceRow>
      {shortfall ? (
        // In the words a revoke fails with at its turn, said before the start.
        <SizableText
          testID={ApprovalManagementTestIDs.bulkRevokeShortfall}
          size="$bodyMd"
          color="$textCritical"
          py="$1.5"
        >
          {intl.formatMessage(
            {
              id: ETranslations.msg__str_is_required_for_network_fees_top_up_str_to_make_tx,
            },
            { symbol: shortfall.symbol, amount: shortfall.fillUpAmount },
          )}
        </SizableText>
      ) : null}
    </YStack>
  );
}

// What the revokes take together on a network where they share their
// account's energy and bandwidth (TRON), in the words and the order of the
// confirm page: the resources, the rental that pays for them and its switch,
// and the fee that comes of it. One block per account.
function BulkRevokeResources({
  groups,
  isEditable,
  onRentalEnabledChange,
  signIn,
  isSigningIn,
}: {
  groups: IBulkRevokeResourceGroup[];
  // Until the signing starts.
  isEditable: boolean;
  onRentalEnabledChange: (key: string, isEnabled: boolean) => void;
  // Free energy is there for an account once its owner signs in.
  signIn?: () => void;
  isSigningIn: boolean;
}) {
  const intl = useIntl();
  // A group that could not be estimated as a whole has no block: each of its
  // revokes says what it pays at its own turn.
  const shownGroups = groups.filter(
    (group) => group.resourceFee || group.isLoading,
  );
  if (!shownGroups.length && !signIn) {
    return null;
  }
  return (
    <YStack px="$5" pb="$3" gap="$3">
      {signIn ? (
        <Notice
          type="success"
          icon="GiftOutline"
          title={intl.formatMessage({
            id: ETranslations.subsidy_signin_free_energy__title,
          })}
          action={{
            primary: intl.formatMessage({ id: ETranslations.global_sign_in }),
            primaryTestID: ApprovalManagementTestIDs.bulkRevokeSignInBtn,
            isPrimaryLoading: isSigningIn,
            onPrimaryPress: signIn,
          }}
        />
      ) : null}
      {shownGroups.map((group) => (
        <ResourceGroup
          key={group.key}
          group={group}
          isAccountShown={groups.length > 1}
          isEditable={isEditable}
          onRentalEnabledChange={onRentalEnabledChange}
        />
      ))}
    </YStack>
  );
}

export default memo(BulkRevokeResources);
