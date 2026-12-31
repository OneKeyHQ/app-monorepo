// Where the wallets are: each app wallet is its own place, and a device is one that holds wallets. A device is not a
// wallet: with hidden wallets on it, its standard wallet has a name of its own and stands beside them, in it.
import { isHiddenWallet } from './walletKind';

import type { IGroup, IHome } from './types';

// A device is only told apart from the wallet on it once there is another, a hidden one. Until then the two have one
// name, as an app wallet has.
export const homesOf = (groups: IGroup[] | undefined, standard: string) =>
  groups
    ?.filter((group) => !isHiddenWallet(group))
    .map((group): IHome => {
      const hidden = groups.filter(
        (one) => isHiddenWallet(one) && one.parent?.id === group.id,
      );
      const isDevice = hidden.length > 0;
      const { id, name } = group;
      const own = group.missing ? [] : [{ ...group, name: standard }];
      return {
        id,
        name,
        group,
        isDevice,
        wallets: isDevice
          ? [...own, ...hidden].map((one) => ({ ...one, on: name }))
          : [group],
      };
    });
