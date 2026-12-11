import { memo } from 'react';

import { useIntl } from 'react-intl';

import { ActionList, useClipboard } from '@onekeyhq/components';
import backgroundApiProxy from '@onekeyhq/kit/src/background/instance/backgroundApiProxy';
import { ListItem } from '@onekeyhq/kit/src/components/ListItem';
import useAppNavigation from '@onekeyhq/kit/src/hooks/useAppNavigation';
import { getRetiredPresetNetwork } from '@onekeyhq/shared/src/config/presetNetworks';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import {
  EModalAddressBookRoutes,
  ETabRoutes,
} from '@onekeyhq/shared/src/routes';

import { urlAccountNavigation } from '../../../Home/pages/urlAccount/urlAccountUtils';

import type { IListItemIconButtonProps } from './type';

export function BasicListItemIconButton({
  id,
  address,
  isPortfolioSupported,
  networkId,
}: Pick<
  IListItemIconButtonProps['item'],
  'id' | 'address' | 'isPortfolioSupported'
> & {
  networkId?: IListItemIconButtonProps['item']['networkId'];
}) {
  const intl = useIntl();
  const { copyText } = useClipboard();
  const appNavigation = useAppNavigation();
  const safeAddress = address ?? '';
  const items = [
    {
      label: intl.formatMessage({ id: ETranslations.global_copy_address }),
      icon: 'Copy3Outline' as const,
      onPress: async () => {
        if (safeAddress) {
          copyText(safeAddress);
        }
      },
      testID: `address-menu-copy-${safeAddress}`,
    },
    {
      label: intl.formatMessage({ id: ETranslations.global_edit }),
      icon: 'PencilOutline' as const,
      onPress: () => {
        if (id) {
          appNavigation.push(EModalAddressBookRoutes.EditItemModal, {
            id,
          });
        }
      },
      testID: `address-menu-edit-${safeAddress}`,
    },
    ...(isPortfolioSupported === false ||
    (networkId && getRetiredPresetNetwork(networkId))
      ? []
      : [
          {
            label: intl.formatMessage({ id: ETranslations.global_portfolio }),
            icon: 'PeopleOutline' as const,
            onPress: async () => {
              if (id) {
                const addressBookItem =
                  await backgroundApiProxy.serviceAddressBook.findItemById({
                    id,
                  });
                if (addressBookItem) {
                  // appNavigation.pushModal(EModalRoutes.MainModal, {
                  //   screen: ETabHomeRoutes.TabHomeUrlAccountPage,
                  //   params: {
                  //     address: addressBookItem.address,
                  //     networkId: addressBookItem.networkId,
                  //   },
                  // });
                  appNavigation.switchTab(ETabRoutes.Home);
                  void urlAccountNavigation.pushUrlAccountPage(appNavigation, {
                    address: addressBookItem.address,
                    networkId: addressBookItem.networkId,
                  });
                }
              }
            },
            testID: `address-menu-portfolio-${safeAddress}`,
          },
        ]),
  ];
  return (
    <ActionList
      title={intl.formatMessage({
        id: ETranslations.address_book_menu_title,
      })}
      items={items}
      renderTrigger={
        <ListItem.IconButton
          icon="DotVerSolid"
          testID={`address-menu-${safeAddress}`}
        />
      }
    />
  );
}

export const ListItemIconButton = memo(
  BasicListItemIconButton,
  (prev, next) =>
    prev.id === next.id &&
    prev.address === next.address &&
    prev.isPortfolioSupported === next.isPortfolioSupported &&
    prev.networkId === next.networkId,
);
