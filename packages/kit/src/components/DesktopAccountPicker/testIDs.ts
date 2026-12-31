import { AccountManagerTestIDs } from '../../views/AccountManagerStacks/testIDs';

export const AccountPickerTestIDs = {
  search: 'account-picker-search',
  addWallet: 'account-picker-add-wallet',
  addToDevice: 'account-picker-add-to-device',
  addressType: 'account-picker-address-type',
  addAccount: 'account-picker-add-account',
  moreForAccounts: 'account-picker-more-for-accounts',
  createAddress: 'account-picker-create-address',
  addStandard: 'account-picker-add-standard-wallet',
  notice: 'account-picker-notice',
  retry: 'account-picker-retry',
  unavailable: 'account-picker-unavailable',
  wallet: AccountManagerTestIDs.wallet,
  account: (key: string) => `account-picker-account-${key}`,
  section: (id: string) => `account-picker-section-${id}`,
  more: (name: string) => AccountManagerTestIDs.accountEditButton(name),
  menuItem: (id: string) => `account-picker-menu-${id}`,
} as const;
