import bs58 from 'bs58';

import {
  getBip32FromBase58,
  getBtcForkNetwork,
} from '@onekeyhq/core/src/chains/btc/sdkBtc';
import { OneKeyLocalError } from '@onekeyhq/shared/src/errors';
import accountUtils from '@onekeyhq/shared/src/utils/accountUtils';
import stringUtils from '@onekeyhq/shared/src/utils/stringUtils';
import { normalizeFullWalletXfp } from '@onekeyhq/shared/src/utils/walletXfpUtils';
import type {
  ICloudPublicAccountQrImpl,
  ICloudPublicAccountSnapshot,
} from '@onekeyhq/shared/types/prime/publicAccountSnapshot';

import { PublicAccountSnapshotUnsupportedError } from './publicAccountSnapshotErrors';
import {
  PUBLIC_ACCOUNT_CHAIN_POLICIES,
  isPublicAccountNetwork,
} from './publicAccountSnapshotV2';

export const PUBLIC_ACCOUNT_QR_IMPLS: readonly ICloudPublicAccountQrImpl[] = [
  'btc',
  'evm',
  'sol',
  'tron',
];

const PUBLIC_ACCOUNT_SNAPSHOT_V3_MAX_BYTES = 16 * 1024;

function invalid(): never {
  throw new OneKeyLocalError('Invalid public account snapshot');
}

function object(value: unknown, keys?: string[]): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value))
    return invalid();
  const result = value as Record<string, unknown>;
  let count = 0;
  for (const key in result) {
    if (Object.prototype.hasOwnProperty.call(result, key)) {
      count += 1;
      if (count > 64 || (keys && !keys.includes(key))) return invalid();
    }
  }
  return result;
}

function text(value: unknown, max = 256, empty = false): string {
  if (
    typeof value !== 'string' ||
    value.length > max ||
    (!empty && !value) ||
    Array.from(value).some(
      (character) =>
        character.charCodeAt(0) < 32 || character.charCodeAt(0) === 127,
    )
  )
    return invalid();
  return value;
}

export function isQrPublicAccountSnapshotImpl(
  value: string,
): value is ICloudPublicAccountQrImpl {
  return (PUBLIC_ACCOUNT_QR_IMPLS as readonly string[]).includes(value);
}

function isValidSolanaPublicKeyEncoding(pub: string): boolean {
  if (/^(0x)?[\da-f]{64}$/i.test(pub)) return true;
  try {
    return bs58.decode(pub).length === 32;
  } catch {
    return false;
  }
}

export function normalizePublicAccountSnapshotV3(
  value: unknown,
): ICloudPublicAccountSnapshot {
  const root = object(value, [
    'schema',
    'version',
    'capabilities',
    'wallet',
    'account',
  ]);
  if (root.schema !== 'onekey-public-account' || root.version !== 3)
    return invalid();
  if (!Array.isArray(root.capabilities)) return invalid();
  if (
    root.capabilities.length !== 1 ||
    root.capabilities[0] !== 'account-copy-v3'
  ) {
    throw new PublicAccountSnapshotUnsupportedError();
  }

  const wallet = object(root.wallet, ['kind', 'xfp', 'hidden']);
  if (wallet.kind !== 'qr' || typeof wallet.hidden !== 'boolean') {
    return invalid();
  }
  const normalizedXfp = normalizeFullWalletXfp(text(wallet.xfp, 140));

  const a = object(root.account, [
    'impl',
    'type',
    'networkId',
    'coinType',
    'path',
    'pathIndex',
    'template',
    'idSuffix',
    'name',
    'address',
    'pub',
    'xpub',
    'xpubSegwit',
    'relPath',
    'addresses',
    'networks',
    'createAtNetwork',
  ]);
  const impl = text(a.impl, 32);
  if (!isQrPublicAccountSnapshotImpl(impl)) {
    throw new PublicAccountSnapshotUnsupportedError();
  }

  const chain = PUBLIC_ACCOUNT_CHAIN_POLICIES[impl];
  if (a.type !== chain.type || a.coinType !== chain.coinType) return invalid();

  const template = text(a.template, 128);
  if (!Object.prototype.hasOwnProperty.call(chain.templates, template)) {
    throw new PublicAccountSnapshotUnsupportedError();
  }
  const idSuffix = a.idSuffix === undefined ? undefined : text(a.idSuffix, 64);
  if (chain.templates[template] !== idSuffix) return invalid();

  if (
    !Number.isSafeInteger(a.pathIndex) ||
    Number(a.pathIndex) < 0 ||
    Number(a.pathIndex) >= 2 ** 31
  ) {
    return invalid();
  }
  const pathIndex = a.pathIndex as number;
  const expectedPath = accountUtils.buildPathFromTemplate({
    template,
    index: pathIndex,
  });
  const path = text(a.path, 128);
  if (
    path !==
    (impl === 'btc' ? expectedPath.replace(/\/0\/0$/, '') : expectedPath)
  ) {
    return invalid();
  }

  const networkId = text(a.networkId, 128);
  if (!isPublicAccountNetwork(impl, networkId)) return invalid();

  const networks =
    a.networks === undefined
      ? undefined
      : (() => {
          if (!Array.isArray(a.networks) || a.networks.length > 16)
            return invalid();
          return [...new Set(a.networks.map((id) => text(id, 128)))].toSorted();
        })();
  const createAtNetwork =
    a.createAtNetwork === undefined ? undefined : text(a.createAtNetwork, 128);
  if (
    [...(networks ?? []), ...(createAtNetwork ? [createAtNetwork] : [])].some(
      (id) => !isPublicAccountNetwork(impl, id),
    )
  ) {
    return invalid();
  }

  const address = text(a.address, 256);
  const pub = text(a.pub, 512, impl === 'btc');

  if (impl === 'evm') {
    if (
      !/^0x[\da-f]{40}$/i.test(address) ||
      !/^(0x)?((02|03)[\da-f]{64}|04[\da-f]{128})$/i.test(pub)
    ) {
      return invalid();
    }
  } else if (impl === 'tron') {
    if (
      !/^T[1-9A-HJ-NP-Za-km-z]{33}$/.test(address) ||
      !/^(0x)?((02|03)[\da-f]{64}|04[\da-f]{128})$/i.test(pub)
    ) {
      return invalid();
    }
  } else if (impl === 'sol') {
    if (
      !/^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(address) ||
      !isValidSolanaPublicKeyEncoding(pub)
    ) {
      return invalid();
    }
  } else if (pub && !/^(0x)?((02|03)[\da-f]{64}|04[\da-f]{128})$/i.test(pub)) {
    return invalid();
  }

  const account: ICloudPublicAccountSnapshot['account'] = {
    impl,
    type: chain.type,
    networkId,
    coinType: chain.coinType,
    path,
    pathIndex,
    template,
    idSuffix,
    name: text(a.name, 256, true),
    address,
    pub,
    networks,
    createAtNetwork,
  };

  if (impl === 'btc') {
    account.xpub = text(a.xpub, 120);
    if (!/^(xpub|ypub|zpub)[1-9A-HJ-NP-Za-km-z]{100,116}$/.test(account.xpub)) {
      return invalid();
    }
    if (
      (account.xpub.startsWith('ypub') && !template.startsWith("m/49'/")) ||
      (account.xpub.startsWith('zpub') && !template.startsWith("m/84'/"))
    ) {
      return invalid();
    }
    try {
      const node = getBip32FromBase58({
        network: getBtcForkNetwork('btc'),
        key: account.xpub,
      });
      if (
        !node.isNeutered() ||
        node.depth !== 3 ||
        node.index !== 0x80_00_00_00 + pathIndex
      ) {
        return invalid();
      }
    } catch {
      return invalid();
    }
    account.xpubSegwit =
      a.xpubSegwit === undefined ? undefined : text(a.xpubSegwit, 256);
    const isTaproot = template.startsWith("m/86'/");
    const fingerprint = normalizedXfp.split('--')[0];
    const bareDescriptor = isTaproot ? `tr(${account.xpub})` : account.xpub;
    const qualifiedDescriptor = `tr([${fingerprint}${path.substring(1)}]${account.xpub}/<0;1>/*)`;
    if (
      (isTaproot && !account.xpubSegwit) ||
      (account.xpubSegwit &&
        account.xpubSegwit !== bareDescriptor &&
        !(isTaproot && account.xpubSegwit === qualifiedDescriptor))
    ) {
      return invalid();
    }
    account.relPath = text(a.relPath, 32);
    if (
      !/^[01]\/\d{1,10}$/.test(account.relPath) ||
      Number(account.relPath.split('/')[1]) >= 2 ** 31
    ) {
      return invalid();
    }
    const addresses = object(a.addresses);
    if (Object.keys(addresses).length > 64) return invalid();
    account.addresses = {};
    for (const [key, item] of Object.entries(addresses)) {
      if (
        !/^[01]\/\d{1,10}$/.test(key) ||
        Number(key.split('/')[1]) >= 2 ** 31
      ) {
        return invalid();
      }
      account.addresses[key] = text(item, 128);
    }
    if (account.addresses[account.relPath] !== address) return invalid();
  } else if (
    a.xpub !== undefined ||
    a.xpubSegwit !== undefined ||
    a.relPath !== undefined ||
    a.addresses !== undefined
  ) {
    return invalid();
  }

  const result: ICloudPublicAccountSnapshot = {
    schema: 'onekey-public-account',
    version: 3,
    capabilities: ['account-copy-v3'],
    wallet: {
      kind: 'qr',
      xfp: normalizedXfp,
      hidden: wallet.hidden,
    },
    account,
  };
  if (
    Buffer.byteLength(stringUtils.stableStringify(result), 'utf8') >
    PUBLIC_ACCOUNT_SNAPSHOT_V3_MAX_BYTES
  ) {
    return invalid();
  }
  return result;
}
