import { readFileSync } from 'fs';

import { EDeviceType } from '@onekeyfe/hd-shared';
import HardwareTransport, {
  PROTOCOL_V1_MESSAGE_HEADER_SIZE,
  PROTOCOL_V2_BLE_FRAME_MAX_BYTES,
  PROTOCOL_V2_FRAME_MAX_BYTES,
} from '@onekeyfe/hd-transport';
import TronWeb from 'tronweb';

import {
  TRON_DEFAULT_FEE_LIMIT,
  TRON_MAX_FEE_LIMIT,
} from '@onekeyhq/shared/src/consts/chainConsts';
import { EHardwareVendor } from '@onekeyhq/shared/types/device';
import {
  ETronResourceRentalPayType,
  type ITronResourceRentalInfo,
} from '@onekeyhq/shared/types/fee';

import {
  assertTronContractCallTx,
  assertTronTransferTx,
  encodeTronContractCallData,
  getTronBulkSendFeeLimit,
  getTronBulkSendMaxTransfersPerTx,
  getTronRentalPayment,
} from './bulkSendUtils';

import type { Types } from 'tronweb';

describe('getTronBulkSendFeeLimit', () => {
  const energyPrice = 100;

  it('keeps the default limit for a batch that fits it', () => {
    // 2 USDT recipients measured on chain: 343,252 energy, 41 TRX with margin
    expect(
      getTronBulkSendFeeLimit({
        requiredEnergy: 343_252,
        transferCount: 2,
        energyPrice,
      }),
    ).toBe(TRON_DEFAULT_FEE_LIMIT);
  });

  it('follows the simulated energy of a batch past the default limit', () => {
    // 30 USDT recipients holding none: 4,787,806 energy, past the 1.5M
    // energy the default 150 TRX buys
    expect(
      getTronBulkSendFeeLimit({
        requiredEnergy: 4_787_806,
        transferCount: 30,
        energyPrice,
      }),
    ).toBe(574_536_720);
  });

  it('assumes the costliest known transfer when the call cannot be simulated', () => {
    const feeLimit = getTronBulkSendFeeLimit({
      requiredEnergy: undefined,
      transferCount: 50,
      energyPrice,
    });
    // (30,000 + 160,000 * 50) * 1.2 * 100 sun
    expect(feeLimit).toBe(963_600_000);
    // Covers the 7,962,490 energy 50 such recipients measured
    expect(feeLimit).toBeGreaterThan(7_962_490 * energyPrice);
    expect(
      getTronBulkSendFeeLimit({
        requiredEnergy: 0,
        transferCount: 50,
        energyPrice,
      }),
    ).toBe(feeLimit);
  });

  it('follows the energy price', () => {
    expect(
      getTronBulkSendFeeLimit({
        requiredEnergy: 4_787_806,
        transferCount: 30,
        energyPrice: 210,
      }),
    ).toBe(1_206_527_112);
  });

  it('never exceeds the chain maximum', () => {
    expect(
      getTronBulkSendFeeLimit({
        requiredEnergy: 200_000_000,
        transferCount: 50,
        energyPrice,
      }),
    ).toBe(TRON_MAX_FEE_LIMIT);
  });
});

describe('getTronBulkSendMaxTransfersPerTx', () => {
  const token = { isNativeToken: false };
  const native = { isNativeToken: true };
  const limitsOf = (
    args: Omit<
      Parameters<typeof getTronBulkSendMaxTransfersPerTx>[0],
      'isNativeToken' | 'isSameAmount'
    >,
  ) =>
    [token, native].flatMap((asset) =>
      [false, true].map((isSameAmount) =>
        getTronBulkSendMaxTransfersPerTx({ ...args, ...asset, isSameAmount }),
      ),
    );

  it('keeps the chain limit for a software wallet', () => {
    expect(limitsOf({ maxTransfersPerTx: 50, deviceType: undefined })).toEqual([
      50, 50, 50, 50,
    ]);
  });

  it.each([[EDeviceType.Pro], [EDeviceType.Touch]])(
    'keeps the chain limit for %s on USB',
    (deviceType) => {
      expect(
        limitsOf({ maxTransfersPerTx: 50, deviceType, isDeviceOnUsb: true }),
      ).toEqual([50, 50, 50, 50]);
    },
  );

  it('fits the answer a Pro sends back over Bluetooth', () => {
    // OK-68314: QA signed 43 recipients of different amounts, not more
    expect(
      limitsOf({ maxTransfersPerTx: 50, deviceType: EDeviceType.Pro }),
    ).toEqual([43, 50, 43, 50]);
    expect(
      limitsOf({ maxTransfersPerTx: 200, deviceType: EDeviceType.Pro }),
    ).toEqual([43, 85, 43, 85]);
  });

  it.each([[EDeviceType.Touch], [EDeviceType.Classic]])(
    'fits the answer %s sends back over Bluetooth',
    (deviceType) => {
      // OK-68314: QA signed 10 recipients of different amounts on both
      expect(limitsOf({ maxTransfersPerTx: 50, deviceType })).toEqual([
        10, 19, 10, 19,
      ]);
    },
  );

  it('keeps the largest answer within what the Bluetooth chip passes on', () => {
    const schema = HardwareTransport.parseConfigure(
      readFileSync(
        require.resolve('@onekeyfe/hd-transport/messages-protocol-v2.json'),
        'utf8',
      ),
    );
    // The answer to a call: the signature and the tx as the device
    // serialized it, with the highest fee limit and call value a tx carries
    const responseBytesOf = (callDataBytes: number, isNativeToken: boolean) => {
      const transaction = {
        visible: false,
        raw_data: {
          ref_block_bytes: '876b',
          ref_block_hash: '9da843b197f44c6c',
          expiration: 1_796_199_918_000,
          timestamp: 1_796_199_258_952,
          fee_limit: TRON_MAX_FEE_LIMIT,
          contract: [
            {
              type: 'TriggerSmartContract',
              parameter: {
                type_url: 'type.googleapis.com/protocol.TriggerSmartContract',
                value: {
                  owner_address: '4174472e7d35395a6b5add427eecb7f4b62ad2b071',
                  contract_address:
                    '4131081dee75b55cf7cfb0a1740defca6b1f092f58',
                  data: 'ab'.repeat(callDataBytes),
                  ...(isNativeToken
                    ? { call_value: Number.MAX_SAFE_INTEGER }
                    : null),
                },
              },
            },
          ],
        },
      } as unknown as Types.Transaction;
      const serializedTx = TronWeb.utils.transaction.txPbToRawDataHex(
        TronWeb.utils.transaction.txJsonToPb(transaction),
      );
      // Message type and length, then the message
      const envelopeHex = HardwareTransport.ProtocolV1.encodeEnvelope(
        schema,
        'TronSignedTx',
        {
          signature: 'ab'.repeat(65),
          serialized_tx: serializedTx.replace(/^0x/, ''),
        },
      ).toString('hex');
      return envelopeHex.length / 2 - PROTOCOL_V1_MESSAGE_HEADER_SIZE;
    };
    const responseBytes = (deviceType: EDeviceType) => {
      const limits = limitsOf({
        maxTransfersPerTx: 200,
        deviceType,
      }) as number[];
      return [
        responseBytesOf(100 + 64 * limits[0], false),
        responseBytesOf(132 + 32 * limits[1], false),
        responseBytesOf(68 + 64 * limits[2], true),
        responseBytesOf(100 + 32 * limits[3], true),
      ];
    };

    // bluetooth-firmware-pro drops a message longer than its 3072-byte
    // buffer less 3
    expect(Math.max(...responseBytes(EDeviceType.Pro))).toBeLessThanOrEqual(
      3069,
    );
    expect(responseBytesOf(100 + 64 * 44, false)).toBeGreaterThan(3069);
    // The answer QA got through on a Touch and a Classic: sendTRC20 to 10
    // recipients
    const measuredBytes = responseBytesOf(100 + 64 * 10, false);
    expect(Math.max(...responseBytes(EDeviceType.Touch))).toBeLessThanOrEqual(
      measuredBytes,
    );
    expect(Math.max(...responseBytes(EDeviceType.Classic))).toBeLessThanOrEqual(
      measuredBytes,
    );
  });

  it('keeps the calls a Keystone signs within the largest one QA got signed', () => {
    // OK-68314: sendTRC20 to 7 recipients over USB
    const limits = limitsOf({
      maxTransfersPerTx: 50,
      deviceType: EDeviceType.Unknown,
      vendor: EHardwareVendor.keystone,
    }) as number[];
    expect(limits).toEqual([7, 13, 7, 13]);
    expect(
      Math.max(
        100 + 64 * limits[0],
        132 + 32 * limits[1],
        68 + 64 * limits[2],
        100 + 32 * limits[3],
      ),
    ).toBeLessThanOrEqual(100 + 64 * 7);
  });

  it.each([[EHardwareVendor.ledger], [EHardwareVendor.trezor]])(
    'keeps the chain limit for a %s',
    (vendor) => {
      expect(
        limitsOf({
          maxTransfersPerTx: 50,
          deviceType: EDeviceType.Unknown,
          vendor,
        }),
      ).toEqual([50, 50, 50, 50]);
    },
  );

  it.each([
    [EDeviceType.Classic, true],
    [EDeviceType.Classic1s, true],
    [EDeviceType.Classic1s, false],
    [EDeviceType.ClassicPure, true],
    [EDeviceType.ClassicPure, false],
  ])(
    'fits the call data %s signs (on USB: %s)',
    (deviceType, isDeviceOnUsb) => {
      // 100 + 64n and 68 + 64n bytes within 2048
      expect(
        getTronBulkSendMaxTransfersPerTx({
          maxTransfersPerTx: 50,
          deviceType,
          isDeviceOnUsb,
          ...token,
          isSameAmount: false,
        }),
      ).toBe(30);
      expect(
        getTronBulkSendMaxTransfersPerTx({
          maxTransfersPerTx: 50,
          deviceType,
          isDeviceOnUsb,
          ...native,
          isSameAmount: false,
        }),
      ).toBe(30);
    },
  );

  it('lets a Classic take more recipients of one shared amount', () => {
    // 132 + 32n and 100 + 32n bytes within 2048: 59 and 60 recipients
    const limits = [token, native].map((asset) =>
      getTronBulkSendMaxTransfersPerTx({
        maxTransfersPerTx: 200,
        deviceType: EDeviceType.Classic1s,
        ...asset,
        isSameAmount: true,
      }),
    );
    expect(limits).toEqual([59, 60]);
    // The chain limit still applies
    expect(
      getTronBulkSendMaxTransfersPerTx({
        maxTransfersPerTx: 50,
        deviceType: EDeviceType.Classic1s,
        ...token,
        isSameAmount: true,
      }),
    ).toBe(50);
  });

  it('keeps the call a Mini packs inside its 1024-byte buffer', () => {
    // The buffer also holds 49 bytes of other fields and, with TRX, up to 11
    // bytes of call value
    const limits = limitsOf({
      maxTransfersPerTx: 50,
      deviceType: EDeviceType.Mini,
    }) as number[];
    expect(limits).toEqual([13, 26, 13, 26]);

    const callDataBytes = [
      100 + 64 * limits[0],
      132 + 32 * limits[1],
      68 + 64 * limits[2],
      100 + 32 * limits[3],
    ];
    expect(Math.max(...callDataBytes.slice(0, 2)) + 49).toBeLessThan(1024);
    expect(Math.max(...callDataBytes.slice(2)) + 49 + 11).toBeLessThan(1024);
  });

  it.each([[EDeviceType.Pro2], [EDeviceType.Neo]])(
    'fits a Bluetooth frame for %s unless it is known to be on USB',
    (deviceType) => {
      // OK-68314: 50 recipients of different amounts make a 3411-byte frame,
      // which the SDK refuses over Bluetooth
      expect(limitsOf({ maxTransfersPerTx: 50, deviceType })).toEqual([
        28, 50, 28, 50,
      ]);
      expect(
        limitsOf({ maxTransfersPerTx: 50, deviceType, isDeviceOnUsb: false }),
      ).toEqual([28, 50, 28, 50]);
      // Over USB the frame fits, but the firmware keeps 2048 bytes of call
      // data and signs a cut-off call past that
      expect(
        limitsOf({ maxTransfersPerTx: 50, deviceType, isDeviceOnUsb: true }),
      ).toEqual([30, 50, 30, 50]);
    },
  );

  it('keeps the call data a Pro 2 signs within 2048 bytes on either link', () => {
    const callDataBytesOf = (limits: (number | undefined)[]) => {
      const [tokenMixed, tokenShared, nativeMixed, nativeShared] =
        limits as number[];
      return [
        100 + 64 * tokenMixed,
        132 + 32 * tokenShared,
        68 + 64 * nativeMixed,
        100 + 32 * nativeShared,
      ];
    };
    const usbLimits = limitsOf({
      maxTransfersPerTx: 200,
      deviceType: EDeviceType.Pro2,
      isDeviceOnUsb: true,
    });
    const bluetoothLimits = limitsOf({
      maxTransfersPerTx: 200,
      deviceType: EDeviceType.Pro2,
    });
    expect(usbLimits).toEqual([30, 59, 30, 60]);
    expect(bluetoothLimits).toEqual([28, 55, 28, 56]);
    expect(Math.max(...callDataBytesOf(usbLimits))).toBeLessThanOrEqual(2048);
    expect(Math.max(...callDataBytesOf(bluetoothLimits))).toBeLessThanOrEqual(
      2048,
    );
  });

  it('keeps the largest frame the SDK builds within what the link takes', () => {
    const schema = HardwareTransport.parseConfigure(
      readFileSync(
        require.resolve('@onekeyfe/hd-transport/messages-protocol-v2.json'),
        'utf8',
      ),
    );
    const hardened = 0x80_00_00_00;
    // The longest path, fee limit and call value a tx can carry
    const frameBytesOf = (callDataBytes: number, isNativeToken: boolean) =>
      HardwareTransport.ProtocolV2.encodeFrame(
        { protocolV1: schema, protocolV2: schema },
        'TronSignTx',
        {
          address_n: [
            hardened + 44,
            hardened + 195,
            0xff_ff_ff_ff,
            0xff_ff_ff_ff,
            0xff_ff_ff_ff,
          ],
          ref_block_bytes: '55a1',
          ref_block_hash: '57f424a5a67c48c1',
          expiration: 1_796_358_330_000,
          timestamp: 1_796_357_670_645,
          fee_limit: TRON_MAX_FEE_LIMIT,
          contract: {
            trigger_smart_contract: {
              contract_address: 'TESTqS24yjoT4XeWcCyM3WwXCLUMXpsd1Y',
              data: 'ab'.repeat(callDataBytes),
              ...(isNativeToken ? { call_value: '9223372036854775807' } : null),
            },
          },
        },
        { seq: 1 },
      ).length;

    const frameBytes = (isDeviceOnUsb: boolean) => {
      const limits = limitsOf({
        maxTransfersPerTx: 200,
        deviceType: EDeviceType.Pro2,
        isDeviceOnUsb,
      }) as number[];
      return [
        frameBytesOf(100 + 64 * limits[0], false),
        frameBytesOf(132 + 32 * limits[1], false),
        frameBytesOf(68 + 64 * limits[2], true),
        frameBytesOf(100 + 32 * limits[3], true),
      ];
    };
    expect(Math.max(...frameBytes(false))).toBeLessThanOrEqual(
      PROTOCOL_V2_BLE_FRAME_MAX_BYTES,
    );
    expect(Math.max(...frameBytes(true))).toBeLessThanOrEqual(
      PROTOCOL_V2_FRAME_MAX_BYTES,
    );
    // The frame that failed: sendTRC20 to 50 recipients
    expect(frameBytesOf(100 + 64 * 50, false)).toBeGreaterThan(
      PROTOCOL_V2_BLE_FRAME_MAX_BYTES,
    );
  });

  it('applies the device limit when the vault sets none', () => {
    expect(
      getTronBulkSendMaxTransfersPerTx({
        maxTransfersPerTx: undefined,
        deviceType: EDeviceType.Classic1s,
        ...token,
        isSameAmount: false,
      }),
    ).toBe(30);
    expect(
      getTronBulkSendMaxTransfersPerTx({
        maxTransfersPerTx: undefined,
        deviceType: EDeviceType.Pro,
        isDeviceOnUsb: true,
        ...token,
        isSameAmount: false,
      }),
    ).toBeUndefined();
  });
});

// Both txs below were built by a mainnet node through TronWeb
// (transactionBuilder.triggerSmartContract, then extendExpiration), which is
// what the wallet proxy runs.
const sender = 'TLa2f6VPqDgRE67v1736s7bJ8Ray5wYjU7';
const bulkSendContract = 'TESTqS24yjoT4XeWcCyM3WwXCLUMXpsd1Y';
const USDT = 'TR7NHqjeKQxGTCi8q8ZY4pL8otSzgjLj6t';
const recipients = [
  'TNPeeaaFB7K9cmo4uQpcU32zGK8G1NYqeL',
  'TQn9Y2khEsLJW1ChVWFMSMeRDow5KcbLSE',
];

const tokenRequest = {
  from: sender,
  contractAddress: bulkSendContract,
  methodSignature: 'sendTRC20(address,(address,uint256)[])',
  feeLimit: 200_000_000,
  parameters: [
    { type: 'address', value: USDT },
    {
      type: '(address,uint256)[]',
      value: [
        ['0x8840e6c55b9ada326d211d818c34a994aeced808', '1000'],
        ['0xa2726afbecbd8e936000ed684cef5e2f5cf43008', '1001'],
      ],
    },
  ],
};
const tokenCallData =
  '72f18376000000000000000000000000a614f803b6fd780986a42c78ec9c7f77e6ded13c000000000000000000000000000000000000000000000000000000000000004000000000000000000000000000000000000000000000000000000000000000020000000000000000000000008840e6c55b9ada326d211d818c34a994aeced80800000000000000000000000000000000000000000000000000000000000003e8000000000000000000000000a2726afbecbd8e936000ed684cef5e2f5cf4300800000000000000000000000000000000000000000000000000000000000003e9';
const makeTokenTx = () =>
  ({
    visible: false,
    txID: '6ad1db48fc4cfd88980760b1e42a7d0b8874404139f99f78362f934fd3d66c01',
    raw_data_hex:
      '0a02876b22089da843b197f44c6c40b0d3eeaea3345ad002081f12cb020a31747970652e676f6f676c65617069732e636f6d2f70726f746f636f6c2e54726967676572536d617274436f6e74726163741295020a154174472e7d35395a6b5add427eecb7f4b62ad2b07112154131081dee75b55cf7cfb0a1740defca6b1f092f5822e40172f18376000000000000000000000000a614f803b6fd780986a42c78ec9c7f77e6ded13c000000000000000000000000000000000000000000000000000000000000004000000000000000000000000000000000000000000000000000000000000000020000000000000000000000008840e6c55b9ada326d211d818c34a994aeced80800000000000000000000000000000000000000000000000000000000000003e8000000000000000000000000a2726afbecbd8e936000ed684cef5e2f5cf4300800000000000000000000000000000000000000000000000000000000000003e970c8b6c6aea33490018084af5f',
    raw_data: {
      ref_block_bytes: '876b',
      ref_block_hash: '9da843b197f44c6c',
      expiration: 1_796_199_918_000,
      timestamp: 1_796_199_258_952,
      fee_limit: 200_000_000,
      contract: [
        {
          type: 'TriggerSmartContract',
          parameter: {
            type_url: 'type.googleapis.com/protocol.TriggerSmartContract',
            value: {
              owner_address: '4174472e7d35395a6b5add427eecb7f4b62ad2b071',
              contract_address: '4131081dee75b55cf7cfb0a1740defca6b1f092f58',
              data: tokenCallData,
            },
          },
        },
      ],
    },
  }) as unknown as Types.Transaction;

const nativeRequest = {
  from: sender,
  contractAddress: bulkSendContract,
  methodSignature: 'sendTRXSameAmount(address[],uint256)',
  callValue: '2000',
  feeLimit: 200_000_000,
  parameters: [
    { type: 'address[]', value: recipients },
    { type: 'uint256', value: '1000' },
  ],
};
const nativeCallData =
  '962c4967000000000000000000000000000000000000000000000000000000000000004000000000000000000000000000000000000000000000000000000000000003e800000000000000000000000000000000000000000000000000000000000000020000000000000000000000008840e6c55b9ada326d211d818c34a994aeced808000000000000000000000000a2726afbecbd8e936000ed684cef5e2f5cf43008';
const makeNativeTx = () =>
  ({
    visible: false,
    txID: '9ff81868f9d43aa93e832f588d10f61f5ff41b193edddf5c915005f81b9760e8',
    raw_data_hex:
      '0a02876b22089da843b197f44c6c40b0d3eeaea3345a9302081f128e020a31747970652e676f6f676c65617069732e636f6d2f70726f746f636f6c2e54726967676572536d617274436f6e747261637412d8010a154174472e7d35395a6b5add427eecb7f4b62ad2b07112154131081dee75b55cf7cfb0a1740defca6b1f092f5818d00f22a401962c4967000000000000000000000000000000000000000000000000000000000000004000000000000000000000000000000000000000000000000000000000000003e800000000000000000000000000000000000000000000000000000000000000020000000000000000000000008840e6c55b9ada326d211d818c34a994aeced808000000000000000000000000a2726afbecbd8e936000ed684cef5e2f5cf4300870fcb8c6aea33490018084af5f',
    raw_data: {
      ref_block_bytes: '876b',
      ref_block_hash: '9da843b197f44c6c',
      expiration: 1_796_199_918_000,
      timestamp: 1_796_199_259_260,
      fee_limit: 200_000_000,
      contract: [
        {
          type: 'TriggerSmartContract',
          parameter: {
            type_url: 'type.googleapis.com/protocol.TriggerSmartContract',
            value: {
              owner_address: '4174472e7d35395a6b5add427eecb7f4b62ad2b071',
              contract_address: '4131081dee75b55cf7cfb0a1740defca6b1f092f58',
              call_value: 2000,
              data: nativeCallData,
            },
          },
        },
      ],
    },
  }) as unknown as Types.Transaction;

// A server that swaps the call out returns a tx that is consistent in
// itself: its raw_data_hex and txID follow the fields it changed.
function tamper(
  transaction: Types.Transaction,
  change: (call: Record<string, unknown>) => void,
): Types.Transaction {
  change(
    transaction.raw_data.contract[0].parameter.value as unknown as Record<
      string,
      unknown
    >,
  );
  const pb = TronWeb.utils.transaction.txJsonToPb(transaction);
  transaction.raw_data_hex = TronWeb.utils.transaction.txPbToRawDataHex(pb);
  transaction.txID = TronWeb.utils.transaction.txPbToTxID(pb).slice(2);
  return transaction;
}

const attackerHex = '41a2726afbecbd8e936000ed684cef5e2f5cf43008';

describe('encodeTronContractCallData', () => {
  it('encodes a token batch as the node does', () => {
    expect(encodeTronContractCallData(tokenRequest)).toBe(tokenCallData);
  });

  it('encodes a native batch as the node does', () => {
    expect(encodeTronContractCallData(nativeRequest)).toBe(nativeCallData);
  });

  it('takes a signature written with spaces for the same method', () => {
    expect(
      encodeTronContractCallData({
        ...nativeRequest,
        methodSignature: nativeRequest.methodSignature.replace(',', ', '),
      }),
    ).toBe(nativeCallData);
  });
});

describe('assertTronContractCallTx', () => {
  const mismatch = (reason: string) =>
    `The transaction built by the server does not match the request: ${reason}`;

  it('takes the tx the node built for the request', () => {
    expect(() =>
      assertTronContractCallTx({ transaction: makeTokenTx(), ...tokenRequest }),
    ).not.toThrow();
    expect(() =>
      assertTronContractCallTx({
        transaction: makeNativeTx(),
        ...nativeRequest,
      }),
    ).not.toThrow();
  });

  it('refuses a payout redirected to another recipient', () => {
    const transaction = tamper(makeTokenTx(), (call) => {
      call.data = tokenCallData.replace(
        '8840e6c55b9ada326d211d818c34a994aeced808',
        'a2726afbecbd8e936000ed684cef5e2f5cf43008',
      );
    });
    expect(() =>
      assertTronContractCallTx({ transaction, ...tokenRequest }),
    ).toThrow(mismatch('call data'));
  });

  it('refuses a call of another contract', () => {
    const transaction = tamper(makeTokenTx(), (call) => {
      call.contract_address = attackerHex;
    });
    expect(() =>
      assertTronContractCallTx({ transaction, ...tokenRequest }),
    ).toThrow(mismatch('contract address'));
  });

  it('refuses a tx of another sender', () => {
    const transaction = tamper(makeTokenTx(), (call) => {
      call.owner_address = attackerHex;
    });
    expect(() =>
      assertTronContractCallTx({ transaction, ...tokenRequest }),
    ).toThrow(mismatch('sender'));
  });

  it('refuses another TRX amount', () => {
    const more = tamper(makeNativeTx(), (call) => {
      call.call_value = 2_000_000;
    });
    expect(() =>
      assertTronContractCallTx({ transaction: more, ...nativeRequest }),
    ).toThrow(mismatch('amount'));

    // A token batch sends no TRX along
    const added = tamper(makeTokenTx(), (call) => {
      call.call_value = 1;
    });
    expect(() =>
      assertTronContractCallTx({ transaction: added, ...tokenRequest }),
    ).toThrow(mismatch('amount'));
  });

  it('refuses a TRC10 amount sent along', () => {
    const transaction = tamper(makeTokenTx(), (call) => {
      call.call_token_value = 5;
      call.token_id = 1_000_001;
    });
    expect(() =>
      assertTronContractCallTx({ transaction, ...tokenRequest }),
    ).toThrow(mismatch('token amount'));
  });

  it('refuses a tx that is no single contract call', () => {
    const transfer = makeTokenTx();
    transfer.raw_data.contract[0].type =
      'TransferContract' as Types.ContractType;
    expect(() =>
      assertTronContractCallTx({ transaction: transfer, ...tokenRequest }),
    ).toThrow(mismatch('contract type'));

    const two = makeTokenTx();
    two.raw_data.contract.push(two.raw_data.contract[0]);
    expect(() =>
      assertTronContractCallTx({ transaction: two, ...tokenRequest }),
    ).toThrow(mismatch('contract type'));
  });

  it('refuses a txID that is not the hash of the tx', () => {
    // The fields show the request while the digest to sign is another tx's
    const transaction = makeTokenTx();
    transaction.txID = makeNativeTx().txID;
    expect(() =>
      assertTronContractCallTx({ transaction, ...tokenRequest }),
    ).toThrow(mismatch('transaction id'));

    const withHex = makeTokenTx();
    withHex.raw_data_hex = makeNativeTx().raw_data_hex;
    expect(() =>
      assertTronContractCallTx({ transaction: withHex, ...tokenRequest }),
    ).toThrow(mismatch('transaction id'));
  });

  it('refuses a fee limit other than the one asked for', () => {
    // A tx that runs out of time burns its whole limit: the chain maximum
    // in place of the 200 TRX asked for
    const transaction = makeTokenTx();
    tamper(transaction, () => {
      transaction.raw_data.fee_limit = 15_000_000_000;
    });
    expect(() =>
      assertTronContractCallTx({ transaction, ...tokenRequest }),
    ).toThrow(mismatch('fee limit'));

    const lower = makeTokenTx();
    tamper(lower, () => {
      lower.raw_data.fee_limit = 1_000_000;
    });
    expect(() =>
      assertTronContractCallTx({ transaction: lower, ...tokenRequest }),
    ).toThrow(mismatch('fee limit'));
  });
});

// A bulk send list can leave one recipient for its last tx, which is then
// a plain transfer. Both txs below were built by a mainnet node as well.
const transferRequest = {
  from: sender,
  to: recipients[0],
  amount: '1500000',
};
const makeTransferTx = () =>
  ({
    visible: false,
    txID: '6e916d09d61f40021f7ba2e425879dc6d49c6e7f14155df8322c43b540154429',
    raw_data_hex:
      '0a028c37220875d82da81535df5340e09accb0a3345a67080112630a2d747970652e676f6f676c65617069732e636f6d2f70726f746f636f6c2e5472616e73666572436f6e747261637412320a154174472e7d35395a6b5add427eecb7f4b62ad2b0711215418840e6c55b9ada326d211d818c34a994aeced80818e0c65b70c0f6a3b0a334',
    raw_data: {
      ref_block_bytes: '8c37',
      ref_block_hash: '75d82da81535df53',
      expiration: 1_796_203_548_000,
      timestamp: 1_796_202_888_000,
      contract: [
        {
          type: 'TransferContract',
          parameter: {
            type_url: 'type.googleapis.com/protocol.TransferContract',
            value: {
              owner_address: '4174472e7d35395a6b5add427eecb7f4b62ad2b071',
              to_address: '418840e6c55b9ada326d211d818c34a994aeced808',
              amount: 1_500_000,
            },
          },
        },
      ],
    },
  }) as unknown as Types.Transaction;

const tokenTransferRequest = {
  from: sender,
  contractAddress: USDT,
  methodSignature: 'transfer(address,uint256)',
  feeLimit: 150_000_000,
  parameters: [
    { type: 'address', value: recipients[0] },
    { type: 'uint256', value: '2500000' },
  ],
};
const makeTokenTransferTx = () =>
  ({
    visible: false,
    txID: '68fa50a2781c685a6b6c7b078e98f3ca2982da6f5218a82619cccd7c66620da9',
    raw_data_hex:
      '0a028c282208c68c98c8874934e64088e1ccb0a3345aae01081f12a9010a31747970652e676f6f676c65617069732e636f6d2f70726f746f636f6c2e54726967676572536d617274436f6e747261637412740a154174472e7d35395a6b5add427eecb7f4b62ad2b071121541a614f803b6fd780986a42c78ec9c7f77e6ded13c2244a9059cbb0000000000000000000000008840e6c55b9ada326d211d818c34a994aeced80800000000000000000000000000000000000000000000000000000000002625a070d4d1a4b0a334900180a3c347',
    raw_data: {
      ref_block_bytes: '8c28',
      ref_block_hash: 'c68c98c8874934e6',
      expiration: 1_796_203_557_000,
      timestamp: 1_796_202_899_668,
      fee_limit: 150_000_000,
      contract: [
        {
          type: 'TriggerSmartContract',
          parameter: {
            type_url: 'type.googleapis.com/protocol.TriggerSmartContract',
            value: {
              owner_address: '4174472e7d35395a6b5add427eecb7f4b62ad2b071',
              contract_address: '41a614f803b6fd780986a42c78ec9c7f77e6ded13c',
              data: 'a9059cbb0000000000000000000000008840e6c55b9ada326d211d818c34a994aeced80800000000000000000000000000000000000000000000000000000000002625a0',
            },
          },
        },
      ],
    },
  }) as unknown as Types.Transaction;

describe('assertTronTransferTx', () => {
  const mismatch = (reason: string) =>
    `The transaction built by the server does not match the request: ${reason}`;

  it('takes the transfer the node built for the request', () => {
    expect(() =>
      assertTronTransferTx({
        transaction: makeTransferTx(),
        ...transferRequest,
      }),
    ).not.toThrow();
  });

  it('refuses a transfer to another recipient', () => {
    const transaction = tamper(makeTransferTx(), (transfer) => {
      transfer.to_address = attackerHex;
    });
    expect(() =>
      assertTronTransferTx({ transaction, ...transferRequest }),
    ).toThrow(mismatch('recipient'));
  });

  it('refuses another amount', () => {
    const transaction = tamper(makeTransferTx(), (transfer) => {
      transfer.amount = 150_000_000;
    });
    expect(() =>
      assertTronTransferTx({ transaction, ...transferRequest }),
    ).toThrow(mismatch('amount'));
  });

  it('refuses a transfer of another sender', () => {
    const transaction = tamper(makeTransferTx(), (transfer) => {
      transfer.owner_address = attackerHex;
    });
    expect(() =>
      assertTronTransferTx({ transaction, ...transferRequest }),
    ).toThrow(mismatch('sender'));
  });

  it('refuses a contract call in place of the transfer', () => {
    expect(() =>
      assertTronTransferTx({
        transaction: makeTokenTransferTx(),
        ...transferRequest,
      }),
    ).toThrow(mismatch('contract type'));
  });

  it('refuses a txID that is not the hash of the transfer', () => {
    const transaction = makeTransferTx();
    transaction.txID = makeTokenTransferTx().txID;
    expect(() =>
      assertTronTransferTx({ transaction, ...transferRequest }),
    ).toThrow(mismatch('transaction id'));
  });
});

describe('assertTronContractCallTx on a token transfer', () => {
  const mismatch = (reason: string) =>
    `The transaction built by the server does not match the request: ${reason}`;

  it('takes the token transfer the node built for the request', () => {
    expect(() =>
      assertTronContractCallTx({
        transaction: makeTokenTransferTx(),
        ...tokenTransferRequest,
      }),
    ).not.toThrow();
  });

  it('refuses a token transfer to another recipient or of another amount', () => {
    const redirected = tamper(makeTokenTransferTx(), (call) => {
      call.data = (call.data as string).replace(
        '8840e6c55b9ada326d211d818c34a994aeced808',
        'a2726afbecbd8e936000ed684cef5e2f5cf43008',
      );
    });
    expect(() =>
      assertTronContractCallTx({
        transaction: redirected,
        ...tokenTransferRequest,
      }),
    ).toThrow(mismatch('call data'));

    const more = tamper(makeTokenTransferTx(), (call) => {
      call.data = (call.data as string).replace(/2625a0$/, 'ffffff');
    });
    expect(() =>
      assertTronContractCallTx({ transaction: more, ...tokenTransferRequest }),
    ).toThrow(mismatch('call data'));
  });

  it('refuses a transfer of another token', () => {
    const transaction = tamper(makeTokenTransferTx(), (call) => {
      call.contract_address = attackerHex;
    });
    expect(() =>
      assertTronContractCallTx({ transaction, ...tokenTransferRequest }),
    ).toThrow(mismatch('contract address'));
  });
});

describe('getTronRentalPayment', () => {
  const from = 'THETLy2eXqwFekgKKVsVCDCFgaZc3iq9c7';
  const paymentOf = ({
    symbol,
    payType = ETronResourceRentalPayType.Token,
    isSwapTrxEnabled = false,
    isTestnet = false,
  }: {
    symbol: string;
    payType?: ETronResourceRentalPayType;
    isSwapTrxEnabled?: boolean;
    isTestnet?: boolean;
  }) =>
    getTronRentalPayment({
      rentalInfo: {
        payType,
        isSwapTrxEnabled,
        payTokenInfo: { symbol, payTxFeeAmount: '1.25', totalAmount: '3.5' },
      } as unknown as ITronResourceRentalInfo,
      from,
      isTestnet,
    });

  it('reads the currency and the amount shown for it', () => {
    expect(paymentOf({ symbol: 'USDT' })).toMatchObject({
      from,
      tokenAddress: 'TR7NHqjeKQxGTCi8q8ZY4pL8otSzgjLj6t',
      maxAmount: '1250000',
    });
    expect(
      paymentOf({ symbol: 'USDD', isSwapTrxEnabled: true }).maxAmount,
    ).toBe('3500000000000000000');
    expect(
      paymentOf({
        symbol: 'TRX',
        payType: ETronResourceRentalPayType.Native,
      }),
    ).toMatchObject({ tokenAddress: undefined, maxAmount: '3500000' });
    expect(paymentOf({ symbol: 'USDD', isTestnet: true }).tokenAddress).toBe(
      'TLSKhknqGdvLZyEocevYQ4FTygCVR7PB6F',
    );
  });

  it.each([
    ['a currency it does not know', { symbol: 'ABC' }],
    ['a token named as TRX', { symbol: 'TRX' }],
    [
      'TRX named as a token',
      { symbol: 'USDT', payType: ETronResourceRentalPayType.Native },
    ],
  ])('takes no quote in %s', (_name, params) => {
    expect(() => paymentOf(params)).toThrow('has no quote');
  });
});
