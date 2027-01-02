/*
yarn jest packages/kit-bg/src/vaults/impls/tron/Keyring.signingChecks.test.ts

Every TRON signer holds the transaction id and the raw bytes against the
content of the tx before it asks for a signature.
*/
import { cloneDeep } from 'lodash';
import TronWeb from 'tronweb';

import type { IEncodedTxTron } from '@onekeyhq/core/src/chains/tron/types';
import stringUtils from '@onekeyhq/shared/src/utils/stringUtils';

import { KeyringHardware } from './KeyringHardware';
import { KeyringHardwareKeystone } from './KeyringHardwareKeystone';
import { KeyringHardwareLedger } from './KeyringHardwareLedger';
import { KeyringHardwareTrezor } from './KeyringHardwareTrezor';
import { KeyringQr } from './KeytringQr';

// The signers pull in the localDb singleton, whose constructor opens
// IndexedDB at module load and crashes under jest's node environment.
jest.mock('../../../dbs/local/localDbInstance', () => ({
  __esModule: true,
  default: {},
}));

// One-time keys
const signerKey = '0a'.repeat(32);
const address = TronWeb.utils.crypto.pkToAddress(signerKey) as string;
const otherAddress = TronWeb.utils.crypto.pkToAddress('0b'.repeat(32));
const path = "m/44'/195'/0'/0/0";

function transfer(amount: number): IEncodedTxTron {
  const tx = {
    visible: false,
    raw_data: {
      ref_block_bytes: '876b',
      ref_block_hash: '9da843b197f44c6c',
      expiration: 1_796_199_918_000,
      timestamp: 1_796_199_258_952,
      contract: [
        {
          type: 'TransferContract',
          parameter: {
            type_url: 'type.googleapis.com/protocol.TransferContract',
            value: {
              owner_address: TronWeb.utils.address.toHex(address),
              to_address: TronWeb.utils.address.toHex(otherAddress as string),
              amount,
            },
          },
        },
      ],
    },
  };
  const pb: unknown = TronWeb.utils.transaction.txJsonToPb(tx);
  return {
    ...tx,
    // In lower case, as a node writes it
    raw_data_hex: TronWeb.utils.transaction.txPbToRawDataHex(pb).toLowerCase(),
    txID: TronWeb.utils.transaction.txPbToTxID(pb).replace(/^0x/, ''),
  } as unknown as IEncodedTxTron;
}

const encodedTx = transfer(1_500_000);
const otherTx = transfer(9_000_000);
const { raw_data_hex: _rawDataHex, ...withoutRawDataHex } = encodedTx;
const signature = TronWeb.utils.crypto.signBytes(
  signerKey,
  Buffer.from(encodedTx.raw_data_hex, 'hex'),
);

type ISignerKeyring = {
  signTransaction: (params: never) => Promise<{ txid: string; rawTx: string }>;
};

const vault = {
  getAccountPath: async () => path,
  getAccountAddress: async () => address,
  getAccount: async () => ({ path, address }),
};

const signers: [string, (sign: jest.Mock) => ISignerKeyring, string][] = [
  [
    'OneKey hardware',
    (sign) =>
      Object.assign(Object.create(KeyringHardware.prototype), {
        vault,
        getHardwareSDKInstance: async () => ({ tronSignTransaction: sign }),
      }) as ISignerKeyring,
    'onekey',
  ],
  ...(
    [
      ['Ledger', KeyringHardwareLedger, 'ledger'],
      ['Trezor', KeyringHardwareTrezor, 'trezor'],
      ['Keystone', KeyringHardwareKeystone, 'keystone'],
    ] as const
  ).map(([name, Keyring, vendor]): (typeof signers)[number] => [
    name,
    (sign) =>
      Object.assign(Object.create(Keyring.prototype as object), {
        vault,
        backgroundApi: {
          serviceThirdPartyHardware: {
            getAdapterForVendor: async () => ({
              hw: { tronSignTransaction: sign },
            }),
          },
        },
      }) as ISignerKeyring,
    vendor,
  ]),
  [
    'QR wallet',
    (sign) =>
      Object.assign(Object.create(KeyringQr.prototype), {
        vault,
        // Shows the request as a QR code and reads the answer
        baseSignByQrcode: async (
          _params: unknown,
          {
            signRequestUrBuilder,
            signedResultBuilder,
          }: {
            signRequestUrBuilder: (request: unknown) => Promise<unknown>;
            signedResultBuilder: (answer: unknown) => Promise<unknown>;
          },
        ) => {
          await signRequestUrBuilder({
            path,
            account: { address },
            requestId: 'r1',
            xfp: 'aabbccdd',
          });
          return signedResultBuilder({ signatureUr: {}, requestId: 'r1' });
        },
        generateSignRequest: sign,
        parseSignature: async () => ({ signature, requestId: 'r1' }),
      }) as ISignerKeyring,
    'qr',
  ],
];

describe.each(signers)('%s', (_name, makeKeyring, vendor) => {
  const signWith = (sign: jest.Mock, tx: unknown) =>
    makeKeyring(sign).signTransaction({
      unsignedTx: { encodedTx: tx },
      password: '',
      deviceParams: {
        dbDevice: {
          id: 'device-1',
          vendor,
          connectId: `${vendor}-wallet:test`,
          deviceId: 'wallet-id',
          settingsRaw: JSON.stringify({
            chainFingerprints: { tron: 'aabbccdd' },
          }),
        },
      },
    } as never);

  it('signs a tx whose id stands for its content', async () => {
    const sign = jest
      .fn()
      .mockResolvedValue({ success: true, payload: { signature } });
    const signedTx = await signWith(sign, encodedTx);

    expect(sign).toHaveBeenCalledTimes(1);
    expect(signedTx.txid).toBe(encodedTx.txID);
    expect(stringUtils.stableStringify(JSON.parse(signedTx.rawTx))).toBe(
      stringUtils.stableStringify({ ...encodedTx, signature: [signature] }),
    );
  });

  it.each<[string, unknown]>([
    ['no raw_data_hex', withoutRawDataHex],
    ['raw_data_hex undefined', { ...encodedTx, raw_data_hex: undefined }],
    ['raw_data_hex null', { ...encodedTx, raw_data_hex: null }],
    ['raw_data_hex empty', { ...encodedTx, raw_data_hex: '' }],
    ['id with 0x', { ...encodedTx, txID: `0x${encodedTx.txID}` }],
    ['id in upper case', { ...encodedTx, txID: encodedTx.txID.toUpperCase() }],
    [
      'id with 0x in upper case',
      { ...encodedTx, txID: `0x${encodedTx.txID.toUpperCase()}` },
    ],
    [
      'id with 0x, no raw_data_hex',
      { ...withoutRawDataHex, txID: `0x${encodedTx.txID}` },
    ],
  ])(
    'signs the same as for a tx written as a node does: %s',
    async (_case, tx) => {
      const sign = jest
        .fn()
        .mockResolvedValue({ success: true, payload: { signature } });
      const before = cloneDeep(tx);

      const signedTx = await signWith(sign, tx);
      const expected = await signWith(sign, encodedTx);

      // The device is asked for the same, down to the bytes
      expect(sign).toHaveBeenCalledTimes(2);
      expect(sign.mock.calls[0]).toEqual(sign.mock.calls[1]);
      expect(signedTx.txid).toBe(expected.txid);
      expect(stringUtils.stableStringify(JSON.parse(signedTx.rawTx))).toBe(
        stringUtils.stableStringify({ ...encodedTx, signature: [signature] }),
      );
      // What was passed in is left as it was
      expect(tx).toStrictEqual(before);
    },
  );

  it.each<[string, unknown]>([
    ['the id of another tx', { ...encodedTx, txID: otherTx.txID }],
    [
      'the raw bytes of another tx',
      { ...encodedTx, raw_data_hex: otherTx.raw_data_hex },
    ],
    [
      'the id and raw bytes of another tx',
      {
        ...encodedTx,
        txID: otherTx.txID,
        raw_data_hex: otherTx.raw_data_hex,
      },
    ],
    ['the content of another tx', { ...encodedTx, raw_data: otherTx.raw_data }],
    [
      'a second contract',
      {
        ...encodedTx,
        raw_data: {
          ...encodedTx.raw_data,
          contract: [
            ...encodedTx.raw_data.contract,
            ...otherTx.raw_data.contract,
          ],
        },
      },
    ],
    [
      'no raw bytes and the id of another tx',
      { ...encodedTx, raw_data_hex: undefined, txID: otherTx.txID },
    ],
    [
      'no raw bytes and no id',
      { ...encodedTx, raw_data_hex: undefined, txID: undefined },
    ],
    [
      'no raw bytes and a second contract',
      {
        ...encodedTx,
        raw_data_hex: undefined,
        raw_data: {
          ...encodedTx.raw_data,
          contract: [
            ...encodedTx.raw_data.contract,
            ...otherTx.raw_data.contract,
          ],
        },
      },
    ],
    ['no content', { ...encodedTx, raw_data: undefined }],
  ])('asks for no signature on a tx with %s', async (_case, tx) => {
    const sign = jest
      .fn()
      .mockResolvedValue({ success: true, payload: { signature } });

    await expect(signWith(sign, tx)).rejects.toThrow(
      'The transaction ID does not match the transaction content',
    );
    expect(sign).not.toHaveBeenCalled();
  });
});
