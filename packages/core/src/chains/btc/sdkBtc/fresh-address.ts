import { getAddressFromXpub } from '.';

import type { ILocalHistory } from '@onekeyhq/kit-bg/src/dbs/simple/entity/SimpleDbEntityLocalHistory';
import appCrypto from '@onekeyhq/shared/src/appCrypto';
import { OneKeyLocalError } from '@onekeyhq/shared/src/errors';
import bufferUtils from '@onekeyhq/shared/src/utils/bufferUtils';

import type { EAddressEncodings } from '../../../types';
import type {
  IBtcBlockbookDerivedInfo,
  IBtcForkNetwork,
  IBtcFreshAddress,
  IBtcFreshAddressStructure,
  IEncodedTxBtc,
} from '../types';

const EMPTY_LOCAL_USED_ADDRESSES_HASH =
  'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855'; // sha256('')

// The only sync failure detail allowed into logs. Messages stay static too:
// never put the xpub or an address in one, error text ends up in exported
// diagnostics.
export enum EBtcFreshAddressSyncFailure {
  AccountXpubNotFound = 'accountXpubNotFound',
  AccountAddressInvalid = 'accountAddressInvalid',
  AccountPathInvalid = 'accountPathInvalid',
  DerivationPathInvalid = 'derivationPathInvalid',
  DerivedAddressMismatch = 'derivedAddressMismatch',
  Unknown = 'unknown',
}

export class BtcFreshAddressSyncError extends OneKeyLocalError {
  constructor(
    readonly failure: EBtcFreshAddressSyncFailure,
    message: string,
  ) {
    super(message);
  }
}

const UNHARDENED_INDEX_REGEX = /^(0|[1-9]\d*)$/;
const HARDENED_INDEX_OFFSET = 2 ** 31;

// e.g. m/49'/0'/0'
function isAccountLevelPath(path: string | undefined): path is string {
  const segments = path ? path.split('/') : [];
  return segments.length === 4 && segments[0] === 'm';
}

// A path that came from the provider is untrusted, in a response or in a cache
// row written from one. Only its branch and index are read, and they are
// re-rooted on the local account path: the result is sent to hardware devices
// as the change destination, so it must never point at another account.
// Returns undefined when either path is not usable.
export function buildBtcAccountBoundPath({
  accountPath,
  providerPath,
}: {
  accountPath: string | undefined;
  providerPath: string | undefined;
}): { path: string; branch: '0' | '1'; index: string } | undefined {
  if (!isAccountLevelPath(accountPath)) {
    return undefined;
  }
  const segments =
    typeof providerPath === 'string' ? providerPath.split('/') : [];
  const branch = segments[4];
  const index = segments[5];
  if (
    segments.length !== 6 ||
    (branch !== '0' && branch !== '1') ||
    !UNHARDENED_INDEX_REGEX.test(index) ||
    Number(index) >= HARDENED_INDEX_OFFSET
  ) {
    return undefined;
  }
  return { path: `${accountPath}/${branch}/${index}`, branch, index };
}

export async function transformAddress({
  network,
  xpub,
  accountPath,
  addressEncoding,
  derivedInfos,
  localUsedAddressesMap,
}: {
  network: IBtcForkNetwork;
  xpub: string;
  accountPath: string;
  addressEncoding: EAddressEncodings;
  derivedInfos: IBtcBlockbookDerivedInfo[];
  localUsedAddressesMap: Record<string, string[]>;
}): Promise<IBtcFreshAddressStructure | undefined> {
  if (!derivedInfos || !Array.isArray(derivedInfos)) return undefined;
  if (!isAccountLevelPath(accountPath)) {
    throw new BtcFreshAddressSyncError(
      EBtcFreshAddressSyncFailure.AccountPathInvalid,
      'transformAddress: invalid account path',
    );
  }
  const addresses = derivedInfos
    .filter((i) => i.type === 'XPUBAddress')
    .map((info) => {
      const bound = buildBtcAccountBoundPath({
        accountPath,
        providerPath: info.path,
      });
      if (!bound) {
        throw new BtcFreshAddressSyncError(
          EBtcFreshAddressSyncFailure.DerivationPathInvalid,
          'transformAddress: invalid derivation path',
        );
      }
      const i = { ...info, path: bound.path };
      if (localUsedAddressesMap && localUsedAddressesMap[i.name]) {
        return {
          ...i,
          transfers: Math.max(
            i.transfers,
            localUsedAddressesMap[i.name].length,
          ),
        };
      }
      return i;
    });
  if (addresses.length < 1) return undefined;
  const internal = addresses.filter((i) => i.path.split('/')[4] === '1');
  const external = addresses.filter((i) => internal.indexOf(i) < 0);

  const toFreshAddress = (
    info: IBtcBlockbookDerivedInfo,
    address: string | undefined,
  ): IBtcFreshAddress => ({
    address,
    name: info.name,
    path: info.path,
    transfers: info.transfers,
    isDerivedByApp: true,
    balance: info.balance,
    totalReceived: info.totalReceived,
    totalSent: info.totalSent,
  });

  // TODO: sort by address_index
  const transformUnusedAddresses = async (
    unusedAddresses: IBtcBlockbookDerivedInfo[],
  ): Promise<IBtcFreshAddress[]> => {
    if (unusedAddresses.length === 0) return [];

    // Only verify the first address to avoid unnecessary async overhead
    const firstAddress = unusedAddresses[0];
    const relativePath = `${firstAddress.path.split('/')[4]}/${
      firstAddress.path.split('/')[5]
    }`;
    const derivedAddress = await getAddressFromXpub({
      curve: 'secp256k1',
      network,
      xpub,
      relativePaths: [relativePath],
      addressEncoding,
      encodeAddress: (encodedAddress) => encodedAddress,
    });

    if (derivedAddress.addresses[relativePath] !== firstAddress.name) {
      throw new BtcFreshAddressSyncError(
        EBtcFreshAddressSyncFailure.DerivedAddressMismatch,
        'transformAddress: derived address not match',
      );
    }

    // Map all addresses synchronously for better performance
    return unusedAddresses.map((i, index) =>
      toFreshAddress(
        i,
        index === 0 ? derivedAddress.addresses[relativePath] : undefined,
      ),
    );
  };

  const [unusedChangeAddresses, unusedFreshAddresses] = await Promise.all([
    transformUnusedAddresses(internal.filter((i) => i.transfers === 0)),
    transformUnusedAddresses(external.filter((i) => i.transfers === 0)),
  ]);

  return {
    change: {
      used: internal
        .filter((i) => i.transfers > 0)
        .map((i) => toFreshAddress(i, i.name)),
      unused: unusedChangeAddresses,
    },
    fresh: {
      used: external
        .filter((i) => i.transfers > 0)
        .map((i) => toFreshAddress(i, i.name)),
      unused: unusedFreshAddresses,
    },
  };
}

export async function getLocalUsedAddressFromLocalPendingTxs({
  pendingTxs,
}: {
  pendingTxs?: ILocalHistory['pendingTxs'];
}) {
  const localUsedAddressesMap: Record<string, string[]> = {};

  const outputs = Object.values(pendingTxs ?? {}).flatMap((accountTxs) =>
    accountTxs.flatMap((tx) => {
      const encodedTx = tx.decodedTx?.encodedTx as IEncodedTxBtc | undefined;
      if (!encodedTx?.outputs?.length) {
        return [];
      }
      const txId = tx.decodedTx?.txid || tx.id;
      return encodedTx.outputs
        .filter((output) => !!output.address)
        .map((output) => ({
          address: output.address,
          txId,
        }));
    }),
  );

  outputs.forEach(({ address, txId }) => {
    if (!localUsedAddressesMap[address]) {
      localUsedAddressesMap[address] = [];
    }
    if (!localUsedAddressesMap[address].includes(txId)) {
      localUsedAddressesMap[address].push(txId);
    }
  });

  for (const txIds of Object.values(localUsedAddressesMap)) {
    txIds.sort((a, b) => a.localeCompare(b));
  }

  const sortedEntries = Object.entries(localUsedAddressesMap)
    .toSorted(([addressA], [addressB]) => addressA.localeCompare(addressB))
    .map(([address, txIds]) => `${address}:${txIds.join(',')}`);

  const serializedEntries = sortedEntries.join('|');
  let localUsedAddressesHash = EMPTY_LOCAL_USED_ADDRESSES_HASH;
  if (serializedEntries.length > 0) {
    const hashBytes = await appCrypto.hash.sha256(
      bufferUtils.utf8ToBytes(serializedEntries),
    );
    localUsedAddressesHash = bufferUtils.bytesToHex(hashBytes);
  }

  return {
    localUsedAddressesHash,
    localUsedAddressesMap,
  };
}
