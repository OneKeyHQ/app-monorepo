import { useEffect, useState } from 'react';

import {
  CommonActions,
  type NavigationProp,
  type RouteProp,
  useNavigation,
} from '@react-navigation/native';

import {
  EAccountManagerStacksRoutes,
  type IAccountManagerStacksParamList,
} from '@onekeyhq/shared/src/routes';

type ISourceRoute = RouteProp<
  IAccountManagerStacksParamList,
  EAccountManagerStacksRoutes.KeylessMigrationSourceAccounts
>;

function getSource(navigation: NavigationProp<IAccountManagerStacksParamList>) {
  return navigation
    .getState()
    .routes.find(
      (route): route is ISourceRoute =>
        route.name ===
        EAccountManagerStacksRoutes.KeylessMigrationSourceAccounts,
    );
}

// Step 1 owns the destination until the wizard is dismissed. A null selection
// means the previous destination disappeared and must be chosen again.
export function useMigrationSelection(walletId?: string) {
  const navigation =
    useNavigation<NavigationProp<IAccountManagerStacksParamList>>();
  const [selectedId, setSelectedId] = useState<string | null | undefined>(
    () => {
      const params = getSource(navigation)?.params;
      return walletId
        ? params?.selectedAccountIdsByWallet?.[walletId]
        : params?.selectedWalletId;
    },
  );

  useEffect(() => {
    if (selectedId === undefined) return;
    const source = getSource(navigation);
    if (!source) return;
    const accounts = source.params.selectedAccountIdsByWallet;
    const saved = walletId
      ? accounts?.[walletId]
      : source.params.selectedWalletId;
    if (selectedId === saved) return;
    navigation.dispatch({
      ...CommonActions.setParams(
        walletId
          ? {
              selectedAccountIdsByWallet: {
                ...accounts,
                [walletId]: selectedId,
              },
            }
          : { selectedWalletId: selectedId },
      ),
      source: source.key,
    });
  }, [navigation, selectedId, walletId]);

  return [selectedId, setSelectedId] as const;
}
