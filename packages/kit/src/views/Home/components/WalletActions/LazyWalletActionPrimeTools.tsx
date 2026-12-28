import type { ComponentProps } from 'react';

import LazyLoad from '@onekeyhq/shared/src/lazyLoad';

import type {
  WalletActionAddressRiskCheck,
  WalletActionBulkCopyAddresses,
} from './WalletActionPrimeTools';

// Loaded when the more menu opens: keeps the Prime gate out of the startup
// bundle, as LazyWalletActionBulkSend does.
export const LazyWalletActionBulkCopyAddresses = LazyLoad<
  ComponentProps<typeof WalletActionBulkCopyAddresses>
>(
  () =>
    import('./WalletActionPrimeTools').then((module) => ({
      default: module.WalletActionBulkCopyAddresses,
    })),
  undefined,
  null,
);

export const LazyWalletActionAddressRiskCheck = LazyLoad<
  ComponentProps<typeof WalletActionAddressRiskCheck>
>(
  () =>
    import('./WalletActionPrimeTools').then((module) => ({
      default: module.WalletActionAddressRiskCheck,
    })),
  undefined,
  null,
);
