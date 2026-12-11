import { useCallback } from 'react';

import backgroundApiProxy from '@onekeyhq/kit/src/background/instance/backgroundApiProxy';
import useAppNavigation from '@onekeyhq/kit/src/hooks/useAppNavigation';
import { usePromiseResult } from '@onekeyhq/kit/src/hooks/usePromiseResult';
import { useAddressBookPersistAtom } from '@onekeyhq/kit-bg/src/states/jotai/atoms/addressBooks';
import {
  EModalAddressBookRoutes,
  EModalRoutes,
} from '@onekeyhq/shared/src/routes';
import { travelModeManager } from '@onekeyhq/shared/src/travelMode';
import { noopObject } from '@onekeyhq/shared/src/utils/miscUtils';

import type { IAddressItem } from '../type';

export const useAddressBookItems = ({
  networkId,
  exact,
  includeRetiredNetworks,
}: {
  networkId?: string;
  exact?: boolean;
  includeRetiredNetworks?: boolean;
} = {}) => {
  const [{ updateTimestamp }] = useAddressBookPersistAtom();
  return usePromiseResult(
    async () => {
      noopObject(updateTimestamp);
      noopObject(networkId);
      if (
        travelModeManager.getRuntimeEnvironmentSync().profile.kind ===
        'travel-mode'
      ) {
        return { items: [] };
      }
      return backgroundApiProxy.serviceAddressBook.getNetworkItems({
        networkId,
        exact,
        includeRetiredNetworks,
      });
    },
    [updateTimestamp, networkId, exact, includeRetiredNetworks],
    { watchLoading: true },
  );
};

export const useAddressBookPick = () => {
  const navigation = useAppNavigation();
  return useCallback(
    async (params: {
      onPick?: (item: IAddressItem) => void;
      networkId?: string;
    }) => {
      navigation.pushModal(EModalRoutes.AddressBookModal, {
        screen: EModalAddressBookRoutes.PickItemModal,
        params,
      });
    },
    [navigation],
  );
};
