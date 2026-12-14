import type { IDBAccount } from '@onekeyhq/kit-bg/src/dbs/local/types';
import {
  EAppEventBusNames,
  appEventBus,
} from '@onekeyhq/shared/src/eventBus/appEventBus';
import { generateUUID } from '@onekeyhq/shared/src/utils/miscUtils';
import networkUtils from '@onekeyhq/shared/src/utils/networkUtils';
import { stableStringify } from '@onekeyhq/shared/src/utils/stringUtils';

import { shouldInvalidateAccountScopedData } from '../../../utils/accountUpdate';

// Tokens are deliberately opaque: route parameters must not contain addresses.
const owners = new Map<string, Map<string, string>>();
// Identities a check found the wallet no longer holds, kept with their
// tokens so the wallet's return to one brings its drafts back
const disproved = new Map<string, Set<string>>();
const listeners = new Set<() => void>();
let revision = 0;
const accountRevisions = new Map<string, number>();

function invalidate() {
  revision += 1;
  listeners.forEach((listener) => listener());
}

export function invalidateExternalWalletOwner(accountId: string) {
  accountRevisions.set(accountId, (accountRevisions.get(accountId) ?? 0) + 1);
  listeners.forEach((listener) => listener());
}

appEventBus.on(EAppEventBusNames.AccountUpdate, (payload) => {
  if (shouldInvalidateAccountScopedData(payload)) invalidate();
});
appEventBus.on(EAppEventBusNames.AccountRemove, (payload) => {
  if (payload?.accountId) {
    owners.delete(payload.accountId);
    disproved.delete(payload.accountId);
    invalidateExternalWalletOwner(payload.accountId);
  } else if (!payload?.indexedAccountId) {
    owners.clear();
    disproved.clear();
    accountRevisions.clear();
    invalidate();
  }
});
appEventBus.on(EAppEventBusNames.WalletRemove, ({ walletId }) => {
  if (walletId === 'external') {
    owners.clear();
    disproved.clear();
    accountRevisions.clear();
    invalidate();
  }
});
appEventBus.on(EAppEventBusNames.WalletClear, () => {
  owners.clear();
  disproved.clear();
  accountRevisions.clear();
  invalidate();
});

export function subscribeExternalWalletOwner(listener: () => void) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export const getExternalWalletRevision = (accountId?: string) =>
  `${revision}|${accountId ? (accountRevisions.get(accountId) ?? 0) : 0}`;

// The addresses a map holds, whatever network files them: a wallet that
// switches chain files the same addresses under the new chain's key
function collectAddresses(addresses?: Record<string, string>) {
  if (!addresses) return undefined;
  const collected = new Set<string>();
  Object.entries(addresses).forEach(([key, value]) => {
    const isEvm =
      key === 'evm' || networkUtils.isEvmNetwork({ networkId: key });
    value.split(',').forEach((item) => {
      const address = item.trim();
      if (address) collected.add(isEvm ? address.toLowerCase() : address);
    });
  });
  return [...collected].toSorted();
}

// The addresses the wallet picked, whatever network files the pick
function collectSelected(
  selected?: Record<string, number>,
  connected?: Record<string, string>,
) {
  if (!selected) return undefined;
  return collectAddresses(
    Object.fromEntries(
      Object.entries(selected).map(([key, index]) => [
        key,
        connected?.[key]?.split(',').filter(Boolean)[index] ?? `#${index}`,
      ]),
    ),
  );
}

// The address each key resolves to, by VaultBase's rules: the key's own
// pick, else the chain family's pick or first address, else the key's first
// address. With no pick a wallet that reorders its addresses resolves another
function collectResolved(
  selected?: Record<string, number>,
  connected?: Record<string, string>,
) {
  if (!connected) return undefined;
  const pick = (key: string, fallbackIndex: number) => {
    const addresses = connected[key]?.split(',').filter(Boolean) ?? [];
    return (
      addresses[selected?.[key] ?? fallbackIndex] ||
      addresses[fallbackIndex] ||
      ''
    );
  };
  return collectAddresses(
    Object.fromEntries(
      Object.keys(connected).map((key) => {
        const impl = key.includes('--')
          ? networkUtils.getNetworkImpl({ networkId: key })
          : key;
        return [key, pick(key, -1) || pick(impl, 0) || pick(key, 0)];
      }),
    ),
  );
}

function isStringRecord(value: unknown): value is Record<string, string> {
  return Boolean(
    value &&
    typeof value === 'object' &&
    !Array.isArray(value) &&
    Object.values(value).every((item) => typeof item === 'string'),
  );
}

function isSelectionRecord(value: unknown): value is Record<string, number> {
  return Boolean(
    value &&
    typeof value === 'object' &&
    !Array.isArray(value) &&
    Object.values(value).every(
      (item) => typeof item === 'number' && Number.isInteger(item),
    ),
  );
}

export function getExternalAccountIdentity(
  account: IDBAccount | undefined,
  accountId: string,
) {
  if (
    !account ||
    account.id !== accountId ||
    typeof account.address !== 'string'
  )
    return undefined;
  const connected =
    'connectedAddresses' in account ? account.connectedAddresses : undefined;
  const selected =
    'selectedAddress' in account ? account.selectedAddress : undefined;
  const addresses = 'addresses' in account ? account.addresses : undefined;
  if (
    (connected !== undefined && !isStringRecord(connected)) ||
    (addresses !== undefined && !isStringRecord(addresses)) ||
    (selected !== undefined && !isSelectionRecord(selected)) ||
    (account.pub !== undefined && typeof account.pub !== 'string')
  )
    return undefined;
  if (
    !account.address &&
    !account.pub &&
    !Object.values(addresses ?? {}).some(Boolean) &&
    !Object.values(connected ?? {}).some(Boolean)
  )
    return undefined;
  // Who the wallet is, not the chain it is on: MetaMask and WalletConnect
  // move createAtNetwork and the address keys on every chain switch
  return stableStringify([
    account.id,
    account.impl,
    account.networks,
    account.coinType,
    account.path,
    account.pub,
    account.impl === 'evm' ? account.address.toLowerCase() : account.address,
    collectAddresses(addresses),
    collectAddresses(connected),
    collectSelected(selected, connected),
    collectResolved(selected, connected),
  ]);
}

export function rememberExternalWalletOwner(
  accountId: string,
  identity: string,
) {
  if (disproved.get(accountId)?.delete(identity))
    listeners.forEach((listener) => listener());
  let byIdentity = owners.get(accountId);
  if (!byIdentity) {
    byIdentity = new Map();
    owners.set(accountId, byIdentity);
  }
  let token = byIdentity.get(identity);
  if (!token) {
    token = generateUUID();
    byIdentity.set(identity, token);
  }
  return token;
}

/**
 * A check found the wallet holding something else: the owner verified for
 * this identity is not current until a check finds the identity again
 */
export function disproveExternalWalletOwner(
  accountId: string,
  identity: string,
) {
  let byAccount = disproved.get(accountId);
  if (!byAccount) {
    byAccount = new Set();
    disproved.set(accountId, byAccount);
  }
  if (byAccount.has(identity)) return;
  byAccount.add(identity);
  listeners.forEach((listener) => listener());
}

export function isExternalWalletOwnerTrusted(
  accountId: string,
  identity: string,
  token: string,
) {
  return (
    owners.get(accountId)?.get(identity) === token &&
    !disproved.get(accountId)?.has(identity)
  );
}

export function hasExternalWalletOwner(token: string) {
  return [...owners.values()].some((byIdentity) =>
    [...byIdentity.values()].includes(token),
  );
}
