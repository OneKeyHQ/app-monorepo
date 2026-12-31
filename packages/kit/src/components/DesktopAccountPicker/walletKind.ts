// What a wallet is, asked in more than one place.
import type { IDBWallet } from '@onekeyhq/kit-bg/src/dbs/local/types';
import { WALLET_TYPE_HD } from '@onekeyhq/shared/src/consts/dbConsts';
import accountUtils from '@onekeyhq/shared/src/utils/accountUtils';

import type { IGroup } from './types';

type IOfWallet = { wallet: IDBWallet };

export const isHiddenWallet = ({ wallet }: IOfWallet) =>
  accountUtils.isHwHiddenWallet({ wallet });

export const isNotBackedUp = ({ wallet }: IOfWallet) =>
  wallet.type === WALLET_TYPE_HD && !wallet.backuped;

// Many accounts are added at once in an app wallet or on a device that connects, never by QR code.
export const hasMany = ({ wallet }: IOfWallet) => {
  const walletId = wallet.id;
  return (
    !wallet.isMocked &&
    (accountUtils.isHdWallet({ walletId }) ||
      accountUtils.isHwWallet({ walletId }))
  );
};

// A device with hidden wallets only can still have a standard one.
export const canAddStandard = ({ wallet }: IOfWallet) =>
  Boolean(wallet.isMocked) && !wallet.deprecated;

export const holdsCurrent = ({ people }: IGroup) =>
  people.some(({ current }) => current);

// A device and its standard wallet are one record, and have one menu: the device's. So a standard wallet beside hidden
// ones has none of its own.
export const hasMenu = ({ on, parent }: IGroup) => !on || Boolean(parent);

// A wallet, with the device it is on when that holds more than this one.
export const whereOf = ({ on, parent, name }: IGroup) =>
  [on ?? parent?.name, name].filter(Boolean).join(' · ');
