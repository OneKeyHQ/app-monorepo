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
import { useIsMounted } from '../../hooks/useIsMounted';

type IWalletBackupOptions = {
  wallet: IDBWallet | undefined;
  onSelected?: (method: 'cloud' | 'phrase' | 'lite' | 'keyTag') => void;
  returnToSource?: boolean;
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
  returnToSource,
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
  const mounted = useIsMounted();

  const {
    handleBackUpByPhrase,
    handleBackUpByLiteCard,
    handleBackUpByKeyTag,
    handleBackUpByCloud,
    supportCloudBackup,
    cloudBackupFeatureInfo,
  } = useBackUpWallet({
    walletId: wallet?.id ?? '',
    returnToSource,
    sourceWallet: returnToSource ? wallet : undefined,
  });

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
              onSelected?.('cloud');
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
          onSelected?.('phrase');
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
              if (returnToSource && !mounted.current) return;
              onSelected?.('lite');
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
          onSelected?.('keyTag');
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
