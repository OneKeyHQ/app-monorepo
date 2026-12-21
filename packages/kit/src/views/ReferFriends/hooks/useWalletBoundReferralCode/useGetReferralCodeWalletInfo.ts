import { useCallback } from 'react';

import backgroundApiProxy from '@onekeyhq/kit/src/background/instance/backgroundApiProxy';
import { getNetworkIdsMap } from '@onekeyhq/shared/src/config/networkIds';
import {
  FIRST_BTC_TAPROOT_ADDRESS_PATH,
  FIRST_EVM_ADDRESS_PATH,
} from '@onekeyhq/shared/src/engine/engineConsts';
import { getVendorProfile } from '@onekeyhq/shared/src/hardware/config/vendorProfile';
import accountUtils from '@onekeyhq/shared/src/utils/accountUtils';

import type { IReferralCodeWalletInfo } from './types';

// EVM "Ledger Live" derivation (packages/kit-bg/src/vaults/impls/evm/settings.ts).
const LEDGER_LIVE_ACCOUNT_ID_SUFFIX = 'LedgerLive';

// ready: the wallet can be checked with the server.
// unsupported: this wallet can never take a referral code.
// noAddress: third-party hardware with no first EVM address to sign with
// (BTC-only firmware, no Ethereum app, account not exported); it can take a
// code once that address is created.
// unavailable: the wallet or its first account could not be read yet.
export type IReferralCodeWalletLookup =
  | { status: 'ready'; walletInfo: IReferralCodeWalletInfo }
  | { status: 'unsupported' }
  | { status: 'noAddress' }
  | { status: 'unavailable' };

function isReferralWalletId(walletId: string) {
  return (
    accountUtils.isHdWallet({ walletId }) ||
    accountUtils.isHwWallet({ walletId })
  );
}

// The first EVM address of a third-party wallet: the standard account #1,
// or Ledger Live account #1, which has the same path and address but is
// stored under a `--LedgerLive` id.
async function findThirdPartyFirstEvmAccountId(walletId: string) {
  const accountIds = [
    `${walletId}--${FIRST_EVM_ADDRESS_PATH}`,
    accountUtils.buildHDAccountId({
      walletId,
      path: FIRST_EVM_ADDRESS_PATH,
      idSuffix: LEDGER_LIVE_ACCOUNT_ID_SUFFIX,
    }),
  ];
  for (const accountId of accountIds) {
    if (
      await backgroundApiProxy.serviceAccount.getDBAccountSafe({ accountId })
    ) {
      return accountId;
    }
  }
  return undefined;
}

async function readReadyReferralWallet(
  walletId: string,
): Promise<IReferralCodeWalletLookup> {
  const wallet = await backgroundApiProxy.serviceAccount.getWallet({
    walletId,
  });
  // Hidden wallets cannot take a code, matching the bind dialog.
  if (accountUtils.isHwHiddenWallet({ wallet })) {
    return { status: 'unsupported' };
  }

  // Third-party hardware (Ledger, Trezor, Keystone) always binds with its
  // first EVM address, like ServiceReferralCode.getReferralCodeWalletInfo.
  // A missing vendor stays OneKey.
  const isThirdParty = getVendorProfile(
    wallet.associatedDeviceInfo?.vendor,
  ).isThirdParty;
  const isBtcOnlyWallet =
    !isThirdParty &&
    (await backgroundApiProxy.serviceHardware.isBtcOnlyWallet({ walletId }));
  const networkId = isBtcOnlyWallet
    ? getNetworkIdsMap().btc
    : getNetworkIdsMap().eth;
  const accountPath = isBtcOnlyWallet
    ? FIRST_BTC_TAPROOT_ADDRESS_PATH
    : FIRST_EVM_ADDRESS_PATH;
  let accountId = `${walletId}--${accountPath}`;
  if (isThirdParty) {
    const evmAccountId = await findThirdPartyFirstEvmAccountId(walletId);
    if (!evmAccountId) {
      return { status: 'noAddress' };
    }
    accountId = evmAccountId;
  }
  const account = await backgroundApiProxy.serviceAccount.getAccount({
    accountId,
    networkId,
  });
  if (!account) {
    return { status: 'unavailable' };
  }
  return {
    status: 'ready',
    walletInfo: {
      wallet,
      walletId,
      networkId,
      accountId,
      address: account.address,
      pubkey: account.pub,
      isBtcOnlyWallet,
    },
  };
}

// Callers that only need an address keep receiving null for both
// unsupported wallets and lookups that are not ready yet.
export async function lookupReferralCodeWallet(
  queryWalletId: string | undefined,
): Promise<IReferralCodeWalletLookup> {
  if (!queryWalletId) {
    return { status: 'unavailable' };
  }
  // QR, watch-only, imported and external wallets can never take a code.
  if (!isReferralWalletId(queryWalletId)) {
    return { status: 'unsupported' };
  }

  try {
    return await readReadyReferralWallet(queryWalletId);
  } catch {
    return { status: 'unavailable' };
  }
}

export function useGetReferralCodeWalletInfo() {
  return useCallback(async (queryWalletId: string | undefined) => {
    const lookup = await lookupReferralCodeWallet(queryWalletId);
    return lookup.status === 'ready' ? lookup.walletInfo : null;
  }, []);
}
