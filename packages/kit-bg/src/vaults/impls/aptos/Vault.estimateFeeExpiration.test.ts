import {
  AccountAddress,
  ChainId,
  Deserializer,
  EntryFunction,
  RawTransaction,
  Serializer,
  SignedTransaction,
  SimpleTransaction,
  TransactionPayloadEntryFunction,
  U64,
} from '@aptos-labs/ts-sdk';

import type { IEncodedTxAptos } from '@onekeyhq/core/src/chains/aptos/types';
import bufferUtils from '@onekeyhq/shared/src/utils/bufferUtils';

import { generateUnsignedTransaction } from './utils';
import VaultAptos from './Vault';

jest.mock('./utils', () => ({
  ...jest.requireActual<typeof import('./utils')>('./utils'),
  generateUnsignedTransaction: jest.fn(),
}));

const NOW_SECS = 1_800_000_000;
// The wallet stamps "now + 3 minutes" on a transaction.
const FRESH_EXPIRATION = BigInt(NOW_SECS + 3 * 60);
// The confirm page has been open for 4 minutes: the expiration stamped when it
// opened is already 1 minute in the past.
const STALE_EXPIRATION = BigInt(NOW_SECS - 60);
const SENDER = `0x${'1'.padStart(64, '0')}`;
const PUBLIC_KEY = `0x${'11'.repeat(32)}`;

function buildTransaction(expirationTimestampSecs: bigint) {
  return new SimpleTransaction(
    new RawTransaction(
      AccountAddress.from(SENDER),
      BigInt(7),
      new TransactionPayloadEntryFunction(
        EntryFunction.build(
          '0x1::aptos_account',
          'transfer',
          [],
          [AccountAddress.from(`0x${'2'.padStart(64, '0')}`), new U64(1)],
        ),
      ),
      BigInt(2000),
      BigInt(100),
      expirationTimestampSecs,
      new ChainId(1),
    ),
  );
}

function toBcsHex(transaction: SimpleTransaction) {
  const serializer = new Serializer();
  transaction.serialize(serializer);
  return bufferUtils.bytesToHex(serializer.toUint8Array());
}

type IEstimateFeeVault = {
  buildEstimateFeeParams: (params: {
    encodedTx: IEncodedTxAptos | undefined;
  }) => Promise<{ encodedTx: { rawSignTx: string } }>;
};

function createVault() {
  // Skip the constructor: only the simulation transaction matters here.
  const vault = Object.create(VaultAptos.prototype) as VaultAptos;
  Object.assign(vault, {
    client: {},
    getAccount: jest.fn(async () => ({ pub: PUBLIC_KEY, address: SENDER })),
  });
  return vault as unknown as IEstimateFeeVault;
}

async function getSimulatedExpiration(encodedTx: IEncodedTxAptos) {
  const { encodedTx: params } = await createVault().buildEstimateFeeParams({
    encodedTx,
  });
  const signedTx = SignedTransaction.deserialize(
    new Deserializer(bufferUtils.hexToBytes(params.rawSignTx)),
  );
  // Compared as text: a failed bigint assertion can't cross the jest worker boundary.
  return signedTx.raw_txn.expiration_timestamp_secs.toString();
}

describe('VaultAptos fee simulation expiration', () => {
  beforeEach(() => {
    jest.spyOn(Date, 'now').mockReturnValue(NOW_SECS * 1000);
  });

  afterEach(() => {
    jest.restoreAllMocks();
    jest.mocked(generateUnsignedTransaction).mockReset();
  });

  it('simulates a wallet-built transfer with a fresh expiration after the page has been open past the built one', async () => {
    jest
      .mocked(generateUnsignedTransaction)
      .mockResolvedValue(buildTransaction(STALE_EXPIRATION));

    await expect(
      getSimulatedExpiration({
        sender: SENDER,
        expiration_timestamp_secs: STALE_EXPIRATION.toString(),
        payload: {
          type: 'entry_function_payload',
          function: '0x1::aptos_account::transfer',
          arguments: [`0x${'2'.padStart(64, '0')}`, '1'],
          type_arguments: [],
        },
      }),
    ).resolves.toBe(FRESH_EXPIRATION.toString());
  });

  it('simulates an editable serialized transaction with a fresh expiration once its own has passed', async () => {
    await expect(
      getSimulatedExpiration({
        sender: SENDER,
        bcsTxn: toBcsHex(buildTransaction(STALE_EXPIRATION)),
      }),
    ).resolves.toBe(FRESH_EXPIRATION.toString());
  });

  it('keeps a later expiration of an editable serialized transaction, as signing does', async () => {
    const laterExpiration = FRESH_EXPIRATION + BigInt(600);

    await expect(
      getSimulatedExpiration({
        sender: SENDER,
        bcsTxn: toBcsHex(buildTransaction(laterExpiration)),
      }),
    ).resolves.toBe(laterExpiration.toString());
  });

  it.each([STALE_EXPIRATION, BigInt(0)].map(String))(
    'keeps the expiration %s of a transaction that must be signed as is, so a real expiry still surfaces',
    async (expiration) => {
      await expect(
        getSimulatedExpiration({
          sender: SENDER,
          bcsTxn: toBcsHex(buildTransaction(BigInt(expiration))),
          disableEditTx: true,
        }),
      ).resolves.toBe(expiration);
    },
  );
});
