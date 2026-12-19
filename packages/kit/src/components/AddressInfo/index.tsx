import { useIntl } from 'react-intl';

import { Badge, Dialog, Stack, Toast, XStack } from '@onekeyhq/components';
import type { IDBIndexedAccount } from '@onekeyhq/kit-bg/src/dbs/local/types';
import { ETranslations } from '@onekeyhq/shared/src/locale/enum/translations';
import { ERootRoutes, ETabRoutes } from '@onekeyhq/shared/src/routes';
import { buildAddressMapInfoKey } from '@onekeyhq/shared/src/utils/historyUtils';
import { EAccountSelectorSceneName } from '@onekeyhq/shared/types';
import type { IAddressInfo } from '@onekeyhq/shared/types/address';

import backgroundApiProxy from '../../background/instance/backgroundApiProxy';
import useAppNavigation from '../../hooks/useAppNavigation';
import { usePromiseResult } from '../../hooks/usePromiseResult';
import { useAccountSelectorActions } from '../../states/jotai/contexts/accountSelector/actions';
import { AccountSelectorProviderMirror } from '../AccountSelector';
import { AddressBadge } from '../AddressBadge';

type IProps = {
  accountId?: string;
  networkId: string;
  address: string;
  allowClickAccountNameSwitch?: boolean;
  withWrapper?: boolean;
  addressMap?: Record<string, IAddressInfo>;
  // Lines the names up as the value above them, across the row's width. Only as wide as they are, the last name wraps
  // on a rounding even where the row has room for it (OK-69830).
  align?: 'flex-start' | 'flex-end';
};

type ISwitchHomeAccountButtonProps = {
  accountId?: string;
  children: React.ReactNode;
  walletAccountName: string;
};
export function SwitchHomeAccountButton({
  accountId,
  walletAccountName,
  children,
}: ISwitchHomeAccountButtonProps) {
  const actions = useAccountSelectorActions();
  const navigation = useAppNavigation();
  const intl = useIntl();
  return (
    <Stack
      onPress={async () => {
        Dialog.show({
          icon: 'SwitchHorOutline',
          title: intl.formatMessage(
            {
              id: ETranslations.history_switch_account_dialog_title,
            },
            {
              account: walletAccountName,
            },
          ), // `Switch primary account to ${walletAccountName}`,
          onConfirm: async () => {
            let indexedAccount: IDBIndexedAccount | undefined;

            const account =
              await backgroundApiProxy.serviceAccount.getDBAccountSafe({
                accountId: accountId || '',
              });

            if (account) {
              indexedAccount =
                await backgroundApiProxy.serviceAccount.getIndexedAccountByAccount(
                  {
                    account,
                  },
                );
            } else {
              // may be indexedAccountId
              indexedAccount =
                await backgroundApiProxy.serviceAccount.getIndexedAccountSafe({
                  id: accountId || '',
                });
            }

            if (!indexedAccount && !account) {
              return;
            }

            // TODO pop to top
            navigation.popStack();
            navigation.popStack();
            navigation.popStack();
            navigation.navigate(
              ERootRoutes.Main,
              {
                screen: ETabRoutes.Home,
                params: {},
              },
              {
                pop: true,
              },
            );

            setTimeout(async () => {
              try {
                const confirmed = await actions.current.confirmAccountSelect({
                  num: 0,
                  othersWalletAccount: indexedAccount ? undefined : account,
                  entry: 'addressInfo',
                  indexedAccount,
                  throwOnError: true,
                });
                // `false` includes a stale request superseded by a newer
                // selection, so only thrown execution failures show a toast.
                if (!confirmed) {
                  // No follow-up work depends on the rejected selection.
                }
              } catch {
                // An uncaught rejection inside setTimeout has no caller left
                // to surface it, so tell the user the switch did not happen.
                Toast.error({
                  title: intl.formatMessage({
                    id: ETranslations.global_an_error_occurred,
                  }),
                  message: intl.formatMessage({
                    id: ETranslations.global_an_error_occurred_desc,
                  }),
                });
              }
            }, 300);
          },
        });
      }}
    >
      {children}
    </Stack>
  );
}

function SwitchHomeAccountContainer(props: ISwitchHomeAccountButtonProps) {
  return (
    <AccountSelectorProviderMirror
      config={{
        sceneName: EAccountSelectorSceneName.home,
      }}
      enabledNum={[0]}
    >
      <SwitchHomeAccountButton {...props} />
    </AccountSelectorProviderMirror>
  );
}

// A long account or contact name ends in an ellipsis inside its badge rather than running past the row (OK-69408): the
// badge already stops at the row's width, but its text didn't shrink with it.
function NameBadgeText({ children }: { children: string }) {
  return (
    <Badge.Text flexShrink={1} userSelect="none">
      {children}
    </Badge.Text>
  );
}

function AddressInfo(props: IProps) {
  const {
    accountId,
    networkId,
    address,
    allowClickAccountNameSwitch,
    withWrapper = true,
    addressMap,
    align,
  } = props;
  const addressQueryResult = usePromiseResult(async () => {
    const result = await backgroundApiProxy.serviceAccountProfile.queryAddress({
      accountId,
      networkId,
      address,
      enableAddressBook: true,
      enableWalletName: true,
      skipValidateAddress: true,
    });
    return result;
  }, [accountId, address, networkId]).result;

  const addressInfoKey = buildAddressMapInfoKey({
    address,
    networkId,
  });

  const addressInfo = addressMap?.[addressInfoKey];

  if (
    !addressQueryResult?.walletAccountName &&
    !addressQueryResult?.addressBookName &&
    !addressInfo
  ) {
    return null;
  }

  const renderWalletAccountName = () => {
    if (!addressQueryResult?.walletAccountName) return null;

    const badge = (
      <Badge badgeType="success" badgeSize="sm">
        <NameBadgeText>{addressQueryResult.walletAccountName}</NameBadgeText>
      </Badge>
    );

    if (allowClickAccountNameSwitch) {
      return (
        <Stack maxWidth="100%">
          <SwitchHomeAccountContainer
            walletAccountName={addressQueryResult.walletAccountName}
            accountId={addressQueryResult?.walletAccountId}
          >
            {badge}
          </SwitchHomeAccountContainer>
        </Stack>
      );
    }

    return <Stack maxWidth="100%">{badge}</Stack>;
  };

  const renderAddressBookName = () => {
    if (!addressQueryResult?.addressBookName) return null;
    return (
      <Badge badgeType="success" badgeSize="sm">
        <NameBadgeText>{addressQueryResult.addressBookName}</NameBadgeText>
      </Badge>
    );
  };

  const renderAddressInfo = () => {
    if (!addressInfo) return null;
    return (
      <AddressBadge
        title={addressInfo.label}
        badgeType={addressInfo.type}
        icon={addressInfo.icon}
      />
    );
  };

  const content = (
    <>
      {renderWalletAccountName()}
      {renderAddressBookName()}
      {renderAddressInfo()}
    </>
  );

  return withWrapper ? (
    // Capped at the row's width, so a badge's long name can end in an ellipsis instead of running past the row.
    <XStack
      gap="$2"
      flexWrap="wrap"
      maxWidth="100%"
      {...(align ? { width: '100%', justifyContent: align } : { flex: 1 })}
    >
      {content}
    </XStack>
  ) : (
    content
  );
}

export { AddressInfo };
