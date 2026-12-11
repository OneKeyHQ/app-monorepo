import { useRef } from 'react';
import type { ComponentProps } from 'react';

import { useIntl } from 'react-intl';

import type { IKeyOfIcons } from '@onekeyhq/components';
import { ActionList } from '@onekeyhq/components';
import type { IDBWallet } from '@onekeyhq/kit-bg/src/dbs/local/types';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import platformEnv from '@onekeyhq/shared/src/platformEnv';
import accountUtils from '@onekeyhq/shared/src/utils/accountUtils';

import { useBackUpWallet } from '../../hooks/useBackUpWallet';

type IWalletBackupOptions = {
  wallet: IDBWallet | undefined;
  onSelected?: () => void;
  onClose?: () => void;
  hideLiteCard?: boolean;
  hideKeyTag?: boolean;
  hidePhrase?: boolean;
  hideCloud?: boolean;
};

// The ways to back a wallet up, for a list opened from a trigger or from an action of its own.
export function useWalletBackupActionList({
  wallet,
  onSelected,
  onClose,
  hideLiteCard,
  hideKeyTag,
  hidePhrase,
  hideCloud,
}: IWalletBackupOptions): Pick<
  ComponentProps<typeof ActionList>,
  'title' | 'items'
> {
  const intl = useIntl();
  const liteBackupInFlight = useRef(false);

  const {
    handleBackUpByPhrase,
    handleBackUpByLiteCard,
    handleBackUpByKeyTag,
    handleBackUpByCloud,
    supportCloudBackup,
    cloudBackupFeatureInfo,
  } = useBackUpWallet({ walletId: wallet?.id ?? '' });

  return {
    title: intl.formatMessage({ id: ETranslations.global_backup }),
    items: [
      !hideCloud &&
      supportCloudBackup &&
      cloudBackupFeatureInfo &&
      wallet?.id &&
      accountUtils.isHdWallet({ walletId: wallet?.id ?? '' })
        ? {
            label: cloudBackupFeatureInfo?.title || '',
            icon: cloudBackupFeatureInfo?.icon as IKeyOfIcons,
            onPress: async () => {
              void handleBackUpByCloud();
              onSelected?.();
            },
            onClose,
          }
        : undefined,
      !hidePhrase && {
        label: intl.formatMessage({
          id: ETranslations.manual_backup,
        }),
        icon: 'SignatureOutline' as IKeyOfIcons,
        onPress: () => {
          void handleBackUpByPhrase();
          onSelected?.();
        },
        onClose,
      },
      !hideLiteCard &&
        platformEnv.isNative &&
        !platformEnv.isNativeIOSMacCatalyst && {
          label: intl.formatMessage({
            id: ETranslations.global_onekey_lite,
          }),
          icon: 'OnekeyLiteOutline' as IKeyOfIcons,
          onPress: () => {
            if (liteBackupInFlight.current) return;
            liteBackupInFlight.current = true;
            // Keep the operation owner mounted after the child menu closes.
            const complete = () => {
              liteBackupInFlight.current = false;
              onSelected?.();
              onClose?.();
            };
            void handleBackUpByLiteCard().then(complete, complete);
          },
        },
      !hideKeyTag && {
        label: intl.formatMessage({
          id: ETranslations.global_onekey_keytag,
        }),
        icon: 'OnekeyKeytagOutline' as IKeyOfIcons,
        onPress: () => {
          void handleBackUpByKeyTag();
          onSelected?.();
        },
        onClose,
      },
    ].filter(Boolean),
  };
}

export function WalletBackupActions({
  children,
  actionListProps,
  ...options
}: IWalletBackupOptions & {
  children: React.ReactNode;
  actionListProps?: Partial<ComponentProps<typeof ActionList>>;
}) {
  const { title, items } = useWalletBackupActionList(options);
  return (
    <ActionList
      title={title}
      items={items}
      renderTrigger={children}
      {...actionListProps}
    />
  );
}
