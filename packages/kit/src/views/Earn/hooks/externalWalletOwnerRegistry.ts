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
    invalidateExternalWalletOwner(payload.accountId);
  } else if (!payload?.indexedAccountId) {
    owners.clear();
    accountRevisions.clear();
    invalidate();
  }
});
appEventBus.on(EAppEventBusNames.WalletRemove, ({ walletId }) => {
  if (walletId === 'external') {
    owners.clear();
    accountRevisions.clear();
    invalidate();
  }
});
appEventBus.on(EAppEventBusNames.WalletClear, () => {
  owners.clear();
  accountRevisions.clear();
  invalidate();
});

export function subscribeExternalWalletOwner(listener: () => void) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export const getExternalWalletRevision = (accountId?: string) =>
  `${revision}|${accountId ? (accountRevisions.get(accountId) ?? 0) : 0}`;

function normalizeAddressMap(addresses?: Record<string, string>) {
  if (!addresses) return undefined;
  return Object.fromEntries(
    Object.entries(addresses).map(([key, value]) => [
      key,
      key === 'evm' || networkUtils.isEvmNetwork({ networkId: key })
        ? value.toLowerCase()
        : value,
    ]),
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
  return stableStringify([
    account.id,
    account.impl,
    account.networks,
    account.createAtNetwork,
    account.coinType,
    account.path,
    account.pub,
    account.impl === 'evm' ? account.address.toLowerCase() : account.address,
    normalizeAddressMap(addresses),
    normalizeAddressMap(connected),
    selected,
  ]);
}

export function rememberExternalWalletOwner(
  accountId: string,
  identity: string,
) {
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

export function hasExternalWalletOwner(token: string) {
  return [...owners.values()].some((byIdentity) =>
    [...byIdentity.values()].includes(token),
  );
}

export function matchesExternalWalletOwner(
  accountId: string,
  identity: string | undefined,
  token: string,
) {
  return Boolean(identity && owners.get(accountId)?.get(identity) === token);
}
