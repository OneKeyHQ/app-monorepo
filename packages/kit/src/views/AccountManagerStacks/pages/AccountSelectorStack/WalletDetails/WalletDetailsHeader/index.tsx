import { useCallback, useMemo } from 'react';

import { isNil } from 'lodash';
import { useIntl } from 'react-intl';

import type { IYStackProps } from '@onekeyhq/components';
import {
  Badge,
  Dialog,
  Icon,
  IconButton,
  SizableText,
  Stack,
  XStack,
  YStack,
} from '@onekeyhq/components';
import { useWalletLocalSecretEnvelopePreflight } from '@onekeyhq/kit/src/components/AccountSelector/hooks/useWalletLocalSecretEnvelopePreflight';
import { WalletLocalSecretEnvelopeStatus } from '@onekeyhq/kit/src/components/AccountSelector/WalletLocalSecretEnvelopeStatus';
import AddressTypeSelector from '@onekeyhq/kit/src/components/AddressTypeSelector/AddressTypeSelector';
import {
  useKeylessSunsetConfig,
  useKeylessWalletIsSunset,
} from '@onekeyhq/kit/src/components/KeylessWallet/useKeylessWallet';
import type { IListItemProps } from '@onekeyhq/kit/src/components/ListItem';
import { ListItem } from '@onekeyhq/kit/src/components/ListItem';
import { WalletAvatar } from '@onekeyhq/kit/src/components/WalletAvatar';
import {
  useAccountSelectorContextDataAtom,
  useSelectedAccount,
} from '@onekeyhq/kit/src/states/jotai/contexts/accountSelector';
import { useAccountSelectorActions } from '@onekeyhq/kit/src/states/jotai/contexts/accountSelector/actions';
import { showWalletAvatarEditDialog } from '@onekeyhq/kit/src/views/AccountManagerStacks/components/WalletAvatarEdit';
import { WalletEditButton } from '@onekeyhq/kit/src/views/AccountManagerStacks/components/WalletEdit/WalletEditButton';
import {
  WalletNotBackedUpBadge,
  WalletRenameButton,
} from '@onekeyhq/kit/src/views/AccountManagerStacks/components/WalletRename';
import { getKeylessSunsetCopy } from '@onekeyhq/kit/src/views/KeylessMigration/keylessSunsetCopy';
import { useOpenKeylessMigration } from '@onekeyhq/kit/src/views/KeylessMigration/useOpenKeylessMigration';
import { WALLET_TYPE_HD } from '@onekeyhq/shared/src/consts/dbConsts';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import platformEnv from '@onekeyhq/shared/src/platformEnv';
import accountUtils from '@onekeyhq/shared/src/utils/accountUtils';
import { EAccountSelectorSceneName } from '@onekeyhq/shared/types';

import { AccountManagerTestIDs } from '../testIDs';

import type { IWalletDetailsProps } from '..';

type IWalletDetailsHeaderProps = {
  editable?: boolean;
  linkedNetworkId?: string;
} & IListItemProps &
  Partial<IWalletDetailsProps>;

export function WalletDetailsHeader({
  wallet,
  device,
  editable,
  linkedNetworkId,
  num,
  title,
  titleProps,
  ...rest
}: IWalletDetailsHeaderProps) {
  const [accountSelectorContextData] = useAccountSelectorContextDataAtom();
  const { selectedAccount } = useSelectedAccount({ num: num ?? 0 });
  const actions = useAccountSelectorActions();
  const intl = useIntl();
  const walletId = wallet?.id;
  const isHomeAccount =
    accountSelectorContextData?.sceneName === EAccountSelectorSceneName.home &&
    (num ?? 0) === 0 &&
    selectedAccount.walletId === walletId;
  useWalletLocalSecretEnvelopePreflight(
    !isHomeAccount &&
      walletId === selectedAccount.focusedWallet &&
      accountUtils.isHdWallet({ walletId })
      ? walletId
      : undefined,
  );

  const _showAboutDevice =
    accountUtils.isHwWallet({ walletId: wallet?.id }) &&
    !accountUtils.isHwHiddenWallet({ wallet });
  const _showRemoveButton = wallet?.id
    ? !accountUtils.isOthersWallet({
        walletId: wallet?.id,
      })
    : false;
  const _isBackupRequired = useMemo(
    () => wallet?.type === WALLET_TYPE_HD && !wallet.backuped,
    [wallet],
  );
  const isAvatarEditable = useMemo(
    () => accountUtils.isHdWallet({ walletId: wallet?.id }) && editable,
    [wallet, editable],
  );

  const isKeylessSunset = useKeylessWalletIsSunset();
  const keylessSunsetConfig = useKeylessSunsetConfig();
  const { openKeylessMigration } = useOpenKeylessMigration();
  const isKeylessWallet = useMemo(
    () =>
      Boolean(
        wallet &&
        (wallet.isKeyless ||
          accountUtils.isKeylessWallet({ walletId: wallet.id })),
      ),
    [wallet],
  );
  const keylessSunsetCopy = useMemo(() => {
    if (!isKeylessSunset || !isKeylessWallet) {
      return undefined;
    }
    return getKeylessSunsetCopy({
      locale: intl.locale,
      phase: keylessSunsetConfig?.phase,
      sunsetTimestamp: keylessSunsetConfig?.sunsetTimestamp,
    });
  }, [
    intl.locale,
    isKeylessSunset,
    isKeylessWallet,
    keylessSunsetConfig?.phase,
    keylessSunsetConfig?.sunsetTimestamp,
  ]);

  const handleOpenKeylessSunsetDialog = useCallback(() => {
    if (!keylessSunsetCopy || !wallet?.id) {
      return;
    }
    const sourceWalletId = wallet.id;
    Dialog.confirm({
      icon: 'ErrorOutline',
      title: keylessSunsetCopy.title,
      description: keylessSunsetCopy.description,
      onConfirmText: keylessSunsetCopy.transferButtonText,
      onConfirm: () => {
        void openKeylessMigration({ sourceWalletId });
      },
    });
  }, [keylessSunsetCopy, openKeylessMigration, wallet?.id]);

  const firmwareType = useMemo(() => {
    return wallet?.firmwareTypeAtCreated;
  }, [wallet?.firmwareTypeAtCreated]);

  return (
    <YStack
      testID={AccountManagerTestIDs.accountSelectorHeader}
      py="$1"
      {...(rest as IYStackProps)}
    >
      <ListItem gap="$1.5">
        <XStack gap="$1.5" alignItems="center" flex={1}>
          <Stack
            borderRadius="$2"
            p="$1"
            m="$-1"
            {...(isAvatarEditable && {
              role: 'button',
              onPress: () =>
                wallet ? showWalletAvatarEditDialog({ wallet }) : null,
              hoverStyle: {
                bg: '$bgHover',
              },
              pressStyle: {
                bg: '$bgActive',
              },
              focusable: true,
              focusVisibleStyle: {
                outlineOffset: 2,
                outlineWidth: 2,
                outlineColor: '$focusRing',
                outlineStyle: 'solid',
              },
            })}
          >
            <Stack>
              <WalletAvatar
                size="$8"
                wallet={wallet}
                firmwareTypeBadge={firmwareType}
              />
              {isAvatarEditable ? (
                <ListItem.Avatar.CornerIcon
                  name="MenuCircleHorSolid"
                  color="$iconSubdued"
                />
              ) : null}
            </Stack>
          </Stack>
          {platformEnv.isWebDappMode ? (
            <SizableText size="$bodyLgMedium" pr="$1.5" numberOfLines={1}>
              {intl.formatMessage({
                id: ETranslations.global_connected_wallet,
              })}
            </SizableText>
          ) : null}
          {!platformEnv.isWebDappMode && wallet ? (
            <YStack flex={1} minWidth={0} mr="$1.5">
              <WalletRenameButton
                wallet={wallet}
                editable={editable}
                showBackupBadge={false}
              />
              <WalletLocalSecretEnvelopeStatus
                credentialId={wallet.id}
                compact
                fallback={
                  keylessSunsetCopy ? (
                    <Badge
                      testID="wallet-keyless-sunset-badge"
                      render={
                        <button
                          type="button"
                          aria-label={keylessSunsetCopy.badgeLabel}
                        />
                      }
                      accessible
                      accessibilityLabel={keylessSunsetCopy.badgeLabel}
                      accessibilityRole="button"
                      badgeSize="sm"
                      badgeType="warning"
                      borderWidth={0}
                      alignSelf="flex-start"
                      ml="$1.5"
                      gap="$1"
                      cursor="pointer"
                      focusable
                      pressStyle={{ opacity: 0.8 }}
                      onPress={handleOpenKeylessSunsetDialog}
                    >
                      <Badge.Text>{keylessSunsetCopy.badgeLabel}</Badge.Text>
                      <Icon
                        name="ChevronRightSmallOutline"
                        size="$3.5"
                        color="$iconCaution"
                      />
                    </Badge>
                  ) : (
                    <WalletNotBackedUpBadge
                      wallet={wallet}
                      alignSelf="flex-start"
                      ml="$1.5"
                    />
                  )
                }
              />
            </YStack>
          ) : null}
        </XStack>

        {/* more edit button */}
        {editable ? <WalletEditButton num={num} wallet={wallet} /> : null}

        {/* single chain deriveType selector */}
        {linkedNetworkId &&
        !isNil(num) &&
        [
          EAccountSelectorSceneName.discover,
          EAccountSelectorSceneName.addressInput,
        ].includes(accountSelectorContextData?.sceneName as any) ? (
          <AddressTypeSelector
            placement="bottom-end"
            walletId={wallet?.id ?? ''}
            networkId={linkedNetworkId}
            indexedAccountId={
              selectedAccount.indexedAccountId ??
              accountUtils.buildIndexedAccountId({
                walletId: wallet?.id ?? '',
                index: 0,
              })
            }
            renderSelectorTrigger={
              <IconButton
                testID="account-manager-icon-btn"
                onPress={() => {}}
                icon="BranchesOutline"
                variant="tertiary"
              />
            }
            onSelect={async ({ deriveType }) => {
              await actions.current.updateSelectedAccountDeriveType({
                num,
                deriveType,
                reason: 'userSelectDeriveType',
              });
            }}
          />
        ) : null}
      </ListItem>
    </YStack>
  );
}
