import { getBtcForkNetwork } from '@onekeyhq/core/src/chains/btc/sdkBtc';
import type { IEncodedTxBtc } from '@onekeyhq/core/src/chains/btc/types';
import type { IUnsignedTxPro } from '@onekeyhq/core/src/types';
import type { IFeeInfoUnit } from '@onekeyhq/shared/types/fee';

import VaultBtc from './Vault';

import type {
  IBuildUnsignedTxParams,
  ITransferInfo,
  ITransferPayload,
  IUtxoInfo,
} from '../../types';

// Addresses of the BIP84 test vectors: the account's first receive address, its second one as the recipient, and its
// first change address.
const ACCOUNT_ADDRESS = 'bc1qcr8te4kr609gcawutmrza0j4xv80jy8z306fyu';
const RECIPIENT_ADDRESS = 'bc1qnjg0jd8228aq7egyzacy8cys3knf9xvrerkf9g';
const CHANGE_ADDRESS = 'bc1q8c6fshw2dlwun7ekn9qwf37cu2rn755upcp6el';

// On some networks the balance the send form shows counts confirmed coins only, while the coin list also has a coin
// that just arrived.
const CONFIRMED_SATS = 5_000_000;
const FORM_MAX_AMOUNT = '0.05';

function utxo({
  index,
  value,
  confirmations,
}: {
  index: number;
  value: number;
  confirmations: number;
}): IUtxoInfo {
  return {
    txid: String(index).repeat(64),
    vout: 0,
    value: String(value),
    address: ACCOUNT_ADDRESS,
    path: "m/84'/0'/0'/0/0",
    confirmations,
  } as IUtxoInfo;
}

type ISweepVault = {
  buildUnsignedTx: (params: IBuildUnsignedTxParams) => Promise<IUnsignedTxPro>;
  updateUnsignedTx: (params: {
    unsignedTx: IUnsignedTxPro;
    feeInfo?: IFeeInfoUnit;
  }) => Promise<IUnsignedTxPro>;
};

function createVault({ arrivedSats }: { arrivedSats: number }) {
  // Skip the constructor: only coin selection matters here.
  const vault = Object.create(VaultBtc.prototype) as VaultBtc;
  Object.assign(vault, {
    networkId: 'btc--0',
    getNetwork: jest.fn(async () => ({
      id: 'btc--0',
      symbol: 'BTC',
      decimals: 8,
      feeMeta: { decimals: 8 },
    })),
    getAccount: jest.fn(async () => ({ address: ACCOUNT_ADDRESS })),
    getBtcForkNetwork: jest.fn(async () => getBtcForkNetwork('btc')),
    getCoinSelectTxType: jest.fn(async () => 'p2wpkh'),
    getChangeAddress: jest.fn(async () => ({
      address: CHANGE_ADDRESS,
      path: "m/84'/0'/0'/1/0",
    })),
    _collectUTXOsInfoByApi: jest.fn(async () => ({
      utxoList: [
        utxo({ index: 1, value: CONFIRMED_SATS, confirmations: 6 }),
        utxo({ index: 2, value: arrivedSats, confirmations: 0 }),
      ],
    })),
    // sat/vB, slowest first; the build takes the middle one.
    _getFeeRate: jest.fn(async () => ['1', '1', '1']),
  });
  return vault as unknown as ISweepVault;
}

function setUtxos(vault: ISweepVault, utxoList: IUtxoInfo[]) {
  Object.assign(vault, {
    _collectUTXOsInfoByApi: jest.fn(async () => ({ utxoList })),
  });
}

function transfer(): ITransferInfo {
  return {
    from: ACCOUNT_ADDRESS,
    to: RECIPIENT_ADDRESS,
    amount: FORM_MAX_AMOUNT,
  };
}

function payload({ isMaxSend }: { isMaxSend: boolean }): ITransferPayload {
  return {
    amountToSend: FORM_MAX_AMOUNT,
    isMaxSend,
    isNFT: false,
    originalRecipient: RECIPIENT_ADDRESS,
  };
}

// sat/vB, as the fee picker hands it over.
function feeAt(feeRate: string): IFeeInfoUnit {
  return { feeUTXO: { feeRate } } as IFeeInfoUnit;
}

function summarize(unsignedTx: IUnsignedTxPro) {
  const encodedTx = unsignedTx.encodedTx as IEncodedTxBtc;
  const paid = encodedTx.outputs.filter((output) => !output.payload?.isChange);
  const spent = encodedTx.inputs.reduce(
    (sum, input) => sum + Number(input.value),
    0,
  );
  const received = encodedTx.outputs.reduce(
    (sum, output) => sum + Number(output.value),
    0,
  );
  return {
    inputCount: encodedTx.inputs.length,
    outputCount: encodedTx.outputs.length,
    paidAddress: paid[0]?.address,
    paidSats: Number(paid[0]?.value),
    feeSats: Number(encodedTx.fee),
    // What the inputs hold beyond the outputs is what the network takes.
    impliedFeeSats: spent - received,
  };
}

describe('VaultBtc max send', () => {
  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('sweeps the confirmed coins when "Max" is what they add up to and the rest cannot pay the fee', async () => {
    // 546 sats arrived, less than the fee of spending them along.
    const vault = createVault({ arrivedSats: 546 });

    const unsignedTx = await vault.buildUnsignedTx({
      transfersInfo: [transfer()],
      transferPayload: payload({ isMaxSend: true }),
      specifiedFeeRate: '0.00000005',
    });

    const tx = summarize(unsignedTx);
    // The coin that just arrived stays where it is.
    expect(tx.inputCount).toBe(1);
    expect(tx.outputCount).toBe(1);
    expect(tx.paidAddress).toBe(RECIPIENT_ADDRESS);
    // What the confirm page shows leaving: the form's balance less the fee.
    expect(tx.paidSats).toBe(CONFIRMED_SATS - tx.feeSats);
    expect(tx.feeSats).toBeGreaterThan(0);
    expect(tx.impliedFeeSats).toBe(tx.feeSats);
  });

  it('still refuses the same amount when it was typed rather than picked with "Max"', async () => {
    const vault = createVault({ arrivedSats: 546 });
    // The refusal is reported through the console too.
    jest.spyOn(console, 'error').mockImplementation(() => undefined);

    await expect(
      vault.buildUnsignedTx({
        transfersInfo: [transfer()],
        transferPayload: payload({ isMaxSend: false }),
        specifiedFeeRate: '0.00000005',
      }),
    ).rejects.toMatchObject({
      className: 'OneKeyErrorInsufficientNativeBalance',
    });
  });

  it('sweeps the confirmed coins rather than drawing the fee from coins that just arrived', async () => {
    const vault = createVault({ arrivedSats: 1_000_000 });

    const unsignedTx = await vault.buildUnsignedTx({
      transfersInfo: [transfer()],
      transferPayload: payload({ isMaxSend: true }),
      specifiedFeeRate: '0.00000005',
    });

    const tx = summarize(unsignedTx);
    expect(tx.inputCount).toBe(1);
    expect(tx.outputCount).toBe(1);
    expect(tx.paidSats).toBe(CONFIRMED_SATS - tx.feeSats);
  });

  it('pays a typed amount in full, the fee and the change coming from the other coins', async () => {
    const vault = createVault({ arrivedSats: 1_000_000 });

    const unsignedTx = await vault.buildUnsignedTx({
      transfersInfo: [transfer()],
      transferPayload: payload({ isMaxSend: false }),
      specifiedFeeRate: '0.00000005',
    });

    const tx = summarize(unsignedTx);
    expect(tx.paidAddress).toBe(RECIPIENT_ADDRESS);
    expect(tx.paidSats).toBe(CONFIRMED_SATS);
    expect(tx.inputCount).toBe(2);
    // The rest comes back as change.
    expect(tx.outputCount).toBe(2);
  });

  it('keeps sweeping the confirmed coins when another fee is picked on the confirm page', async () => {
    const vault = createVault({ arrivedSats: 546 });
    const built = await vault.buildUnsignedTx({
      transfersInfo: [transfer()],
      transferPayload: payload({ isMaxSend: true }),
    });
    const before = summarize(built);
    expect(before.inputCount).toBe(1);
    expect(before.paidSats).toBe(CONFIRMED_SATS - before.feeSats);

    const updated = await vault.updateUnsignedTx({
      unsignedTx: built,
      feeInfo: feeAt('5'),
    });

    const after = summarize(updated);
    expect(after.inputCount).toBe(1);
    expect(after.outputCount).toBe(1);
    expect(after.feeSats).toBeGreaterThan(before.feeSats);
    expect(after.paidSats).toBe(CONFIRMED_SATS - after.feeSats);
  });

  it.each([
    ['the coin that had just arrived confirms', [1_000_000], 1],
    ['yet another coin arrives', [1_000_000, 2_000_000], 0],
  ])(
    'sweeps the same coins right before signing when %s',
    async (_, otherSats, confirmations) => {
      const vault = createVault({ arrivedSats: 1_000_000 });
      const built = await vault.buildUnsignedTx({
        transfersInfo: [transfer()],
        transferPayload: payload({ isMaxSend: true }),
      });
      setUtxos(vault, [
        utxo({ index: 1, value: CONFIRMED_SATS, confirmations: 7 }),
        ...otherSats.map((value, i) =>
          utxo({ index: i + 2, value, confirmations }),
        ),
      ]);

      const tx = summarize(
        await vault.updateUnsignedTx({
          unsignedTx: built,
          feeInfo: feeAt('5'),
        }),
      );
      expect(tx.inputCount).toBe(1);
      expect(tx.outputCount).toBe(1);
      expect(tx.paidSats).toBe(CONFIRMED_SATS - tx.feeSats);
    },
  );

  it('refuses to rebuild the sweep once one of its coins is gone', async () => {
    const vault = createVault({ arrivedSats: 1_000_000 });
    const built = await vault.buildUnsignedTx({
      transfersInfo: [transfer()],
      transferPayload: payload({ isMaxSend: true }),
    });
    setUtxos(vault, [utxo({ index: 2, value: 9_000_000, confirmations: 1 })]);

    await expect(
      vault.updateUnsignedTx({ unsignedTx: built, feeInfo: feeAt('5') }),
    ).rejects.toMatchObject({
      className: 'OneKeyErrorInsufficientNativeBalance',
    });
  });

  it('sweeps every coin, as before, when "Max" is what they all add up to', async () => {
    const vault = createVault({ arrivedSats: 546 });

    const unsignedTx = await vault.buildUnsignedTx({
      transfersInfo: [{ ...transfer(), amount: '0.05000546' }],
      transferPayload: {
        ...payload({ isMaxSend: true }),
        amountToSend: '0.05000546',
      },
      specifiedFeeRate: '0.00000005',
    });

    const tx = summarize(unsignedTx);
    expect(tx.inputCount).toBe(2);
    expect(tx.outputCount).toBe(1);
    expect(tx.paidSats).toBe(CONFIRMED_SATS + 546 - tx.feeSats);
  });

  it('pays a "Max" amount as it is when it is not what the confirmed coins add up to', async () => {
    const vault = createVault({ arrivedSats: 1_000_000 });

    const unsignedTx = await vault.buildUnsignedTx({
      transfersInfo: [{ ...transfer(), amount: '0.04' }],
      transferPayload: {
        ...payload({ isMaxSend: true }),
        amountToSend: '0.04',
      },
      specifiedFeeRate: '0.00000005',
    });

    const tx = summarize(unsignedTx);
    expect(tx.paidSats).toBe(4_000_000);
    expect(tx.outputCount).toBe(2);
  });
});
