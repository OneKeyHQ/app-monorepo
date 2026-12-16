import bs58check from 'bs58check';

import { isWasmRuntimeError } from '@onekeyhq/core/src/utils/privacyChainWorkerClient';
import { OneKeyLocalError } from '@onekeyhq/shared/src/errors/errors/localError';
import stringUtils from '@onekeyhq/shared/src/utils/stringUtils';

import { getKeys, getRuntime, getRuntimeWasm } from './carrier';
import { zcashHexToBytes } from './hex';

import type {
  IZcashDeriveAccountKeysParams,
  IZcashDeriveAccountKeysResult,
  IZcashDeriveAccountParams,
  IZcashDeriveAccountResult,
  IZcashDeriveAddressFromUfvkParams,
  IZcashDeriveAddressFromUfvkResult,
  IZcashDeriveTransparentXpubFromUfvkParams,
  IZcashInspectTransactionParams,
  IZcashInspectedTransaction,
  IZcashNetwork,
  IZcashParseTransparentTransactionsParams,
  IZcashParsedTransparentTransaction,
  IZcashPcztReviewRequest,
  IZcashSignPcztParams,
  IZcashTransactionPolicy,
  IZcashTransparentHardwareCreateParams,
  IZcashTransparentHardwareFinalizeParams,
  IZcashTransparentTxBuildResult,
  IZcashTransparentTxQuote,
  IZcashTransparentTxRequest,
} from '../types/sdk';

export async function inspectTransaction(
  params: IZcashInspectTransactionParams,
): Promise<IZcashInspectedTransaction> {
  const keys = await getKeys();
  return JSON.parse(
    await keys.inspectTransaction(stringUtils.stableStringify(params)),
  ) as IZcashInspectedTransaction;
}

export async function getTransactionPolicy({
  targetHeight,
}: {
  targetHeight: number;
}): Promise<IZcashTransactionPolicy> {
  if (
    !Number.isSafeInteger(targetHeight) ||
    targetHeight < 0 ||
    targetHeight > 0xff_ff_ff_ff
  ) {
    throw new OneKeyLocalError('zcash: invalid target height');
  }
  const keys = await getKeys();
  return JSON.parse(
    await keys.transactionPolicy(targetHeight),
  ) as IZcashTransactionPolicy;
}

// Keys package has no storage/network/SQLite; a compile-time boundary keeps
// spending material from reaching the scanning code even by accident.

function bytesToHex(bytes: Uint8Array): string {
  return Array.from(bytes)
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

export async function validateAddress(params: {
  network: IZcashNetwork;
  address: string;
}): Promise<boolean> {
  const keys = await getKeys();
  return keys.validateAddress(params.network, params.address);
}

export async function deriveAccountKeys(
  params: IZcashDeriveAccountKeysParams,
): Promise<IZcashDeriveAccountKeysResult> {
  const keys = await getKeys();
  const orchardSk = zcashHexToBytes(params.orchardSkHex);
  let ufvk: string;
  try {
    ufvk = await keys.ufvkFromAccountKeys(
      params.network,
      orchardSk,
      params.accountXpub,
      params.hdIndex,
    );
  } finally {
    // Clear even if the wasm call throws. The wire-format string itself can't
    // be cleared in JS.
    orchardSk.fill(0);
  }

  // Unified address omits Sapling (wallet can't spend it - would strand
  // funds) and transparent (would link transparent/shielded activity).
  const unifiedAddress = await keys.unifiedAddress(
    params.network,
    ufvk,
    'orchard',
  );
  const transparentAddress = await keys.transparentAddressFromUfvk(
    params.network,
    ufvk,
  );
  return { ufvk, unifiedAddress, transparentAddress };
}

export async function deriveAccount(
  params: IZcashDeriveAccountParams,
): Promise<IZcashDeriveAccountResult> {
  const { lightwalletdUrl, ...keyParams } = params;
  // Keys first: the Orchard key copy is cleared before the network await.
  const derived = await deriveAccountKeys(keyParams);

  let chainTip: number | null = null;
  try {
    const rt = await getRuntime();
    chainTip = await rt.chainTipAt(lightwalletdUrl);
  } catch (error) {
    if (isWasmRuntimeError(error)) throw error;
    // Offline, or no wallet runtime: null is a documented outcome, not a
    // failure - caller already handles null when picking a birthday.
    chainTip = null;
  }

  return { ...derived, chainTip };
}

export async function deriveAddressFromUfvk(
  params: IZcashDeriveAddressFromUfvkParams,
): Promise<IZcashDeriveAddressFromUfvkResult> {
  const keys = await getKeys();
  return {
    unifiedAddress: await keys.unifiedAddress(
      params.network,
      params.ufvk,
      'orchard',
    ),
    transparentAddress: await keys.transparentAddressFromUfvk(
      params.network,
      params.ufvk,
    ),
  };
}

// UFVK carries only chain code + pubkey; depth/child number come from the
// known account path, parent fingerprint is unused metadata left zero.
const XPUB_VERSION: Record<IZcashNetwork, number> = {
  main: 0x04_88_b2_1e,
  test: 0x04_35_87_cf,
};

export async function deriveTransparentXpubFromUfvk(
  params: IZcashDeriveTransparentXpubFromUfvkParams,
): Promise<{ xpub: string }> {
  const keys = await getKeys();
  const accountKey = Buffer.from(
    await keys.transparentAccountPubKeyFromUfvk(params.network, params.ufvk),
    'hex',
  );
  if (accountKey.length !== 65) {
    throw new OneKeyLocalError(
      `zcash: unexpected transparent account key length ${accountKey.length}`,
    );
  }
  const payload = Buffer.alloc(78);
  payload.writeUInt32BE(XPUB_VERSION[params.network], 0);
  payload[4] = 3; // depth: m/44'/133'/account'
  payload.writeUInt32BE(0, 5); // parent fingerprint unknown
  payload.writeUInt32BE(0x80_00_00_00 + params.hdIndex, 9); // hardened child
  accountKey.copy(payload, 13); // chain code (32) + compressed pubkey (33)
  return { xpub: bs58check.encode(payload) };
}

export async function signPczt(
  params: IZcashSignPcztParams,
): Promise<{ pcztHex: string }> {
  const keys = await getKeys();
  const pczt = zcashHexToBytes(params.pcztHex);
  const reviewJson = stringUtils.stableStringify(params.review);
  // Verify the review before any key is used.
  await keys.pcztVerifyReview(pczt, reviewJson);
  const orchardSk = zcashHexToBytes(params.orchardSkHex);
  const accountXprvBytes = zcashHexToBytes(params.accountXprvHex);
  try {
    const signed = await keys.pcztSignWithAccountKeys(
      params.network,
      orchardSk,
      bs58check.encode(accountXprvBytes),
      params.hdIndex,
      pczt,
      reviewJson,
    );
    return { pcztHex: bytesToHex(signed) };
  } finally {
    // Only clears these copies; the caller's hex strings stay until GC -
    // the host's problem to bound, not fixable at the wasm boundary.
    orchardSk.fill(0);
    accountXprvBytes.fill(0);
    pczt.fill(0);
  }
}

// The copy a hardware signer gets, without Sapling `bsk` and proving fields
// that signing doesn't need (as upstream `redact_pczt_for_signer`). Keep the
// original; combining the device's result into it restores them.
export async function redactPcztForHardwareSigner(params: {
  pcztHex: string;
}): Promise<{ pcztHex: string }> {
  const keys = await getKeys();
  return {
    pcztHex: bytesToHex(
      await keys.pcztRedactForHardwareSigner(zcashHexToBytes(params.pcztHex)),
    ),
  };
}

export async function verifyPcztReview(params: {
  pcztHex: string;
  review: IZcashPcztReviewRequest;
}): Promise<void> {
  const keys = await getKeys();
  await keys.pcztVerifyReview(
    zcashHexToBytes(params.pcztHex),
    stringUtils.stableStringify(params.review),
  );
}

export async function parseTransparentTransactions(
  params: IZcashParseTransparentTransactionsParams,
): Promise<IZcashParsedTransparentTransaction[]> {
  const keys = await getKeys();
  return JSON.parse(
    await keys.parseTransparentTransactions(
      stringUtils.stableStringify(params),
    ),
  ) as IZcashParsedTransparentTransaction[];
}

export async function quoteTransparentTx(
  params: IZcashTransparentTxRequest,
): Promise<IZcashTransparentTxQuote> {
  const keys = await getKeys();
  return JSON.parse(
    await keys.transparentTxQuote(stringUtils.stableStringify(params)),
  ) as IZcashTransparentTxQuote;
}

async function buildStatelessShielding({
  request,
  create,
  sign,
}: {
  request: IZcashTransparentTxRequest;
  create: () => Uint8Array | Promise<Uint8Array>;
  sign: (
    original: Uint8Array,
    proved: Uint8Array,
  ) => Uint8Array | Promise<Uint8Array>;
}): Promise<IZcashTransparentTxBuildResult> {
  const quote = await quoteTransparentTx(request);
  // Load only the computation module: getRuntime() would initialize OPFS.
  const runtime = await getRuntimeWasm();
  const original = await create();
  let proved: Uint8Array | undefined;
  let signed: Uint8Array | undefined;
  try {
    proved = await runtime.pcztProveAtHeight(request.targetHeight, original);
    signed = await sign(original, proved);
    const extracted = JSON.parse(
      await runtime.pcztExtractStateless(signed),
    ) as {
      rawTx: string;
      txid: string;
    };
    return {
      ...extracted,
      feeZat: quote.feeZat,
      expiryHeight: quote.expiryHeight,
      spentOutpoints: quote.spentOutpoints,
    };
  } finally {
    original.fill(0);
    proved?.fill(0);
    signed?.fill(0);
  }
}

export async function buildTransparentTxWithAccountXprv(
  params: IZcashTransparentTxRequest & {
    accountXprvHex: string;
    ufvk?: string;
  },
): Promise<IZcashTransparentTxBuildResult> {
  const { accountXprvHex, ufvk, ...request } = params;
  const keys = await getKeys();
  const accountXprvBytes = zcashHexToBytes(accountXprvHex);
  try {
    if (
      request.recipients.some((recipient) => recipient.address.startsWith('u1'))
    ) {
      const requestJson = stringUtils.stableStringify(request);
      const accountXprv = bs58check.encode(accountXprvBytes);
      return await buildStatelessShielding({
        request,
        create: () =>
          keys.transparentShieldCreateWithAccountXprv(
            requestJson,
            accountXprv,
            ufvk,
          ),
        sign: (original, proved) =>
          keys.transparentShieldSignWithAccountXprv(
            requestJson,
            accountXprv,
            original,
            proved,
            ufvk,
          ),
      });
    }
    return JSON.parse(
      await keys.transparentTxBuildWithAccountXprv(
        stringUtils.stableStringify(request),
        bs58check.encode(accountXprvBytes),
      ),
    ) as IZcashTransparentTxBuildResult;
  } finally {
    accountXprvBytes.fill(0);
  }
}

export async function createTransparentHardwarePczt(
  params: IZcashTransparentHardwareCreateParams,
): Promise<{ pcztHex: string }> {
  const keys = await getKeys();
  const pczt = await keys.transparentTxCreateWithAccountXpub(
    stringUtils.stableStringify(params.request),
    params.accountXpub,
    params.seedFingerprintHex,
    params.ufvk,
  );
  try {
    return { pcztHex: bytesToHex(pczt) };
  } finally {
    pczt.fill(0);
  }
}

export async function finalizeTransparentHardwarePczt(
  params: IZcashTransparentHardwareFinalizeParams,
): Promise<IZcashTransparentTxBuildResult> {
  const keys = await getKeys();
  const quote = await quoteTransparentTx(params.request);
  const original = zcashHexToBytes(params.originalPcztHex);
  const signed = zcashHexToBytes(params.signedPcztHex);
  let combined: Uint8Array | undefined;
  let proved: Uint8Array | undefined;
  try {
    combined = await keys.transparentTxCombineHardwareSigned(
      stringUtils.stableStringify(params.request),
      params.accountXpub,
      original,
      signed,
      params.ufvk,
    );
    const runtime = await getRuntimeWasm();
    proved = await runtime.pcztProveAtHeight(
      params.request.targetHeight,
      combined,
    );
    const extracted = JSON.parse(
      await runtime.pcztExtractStateless(proved),
    ) as {
      rawTx: string;
      txid: string;
    };
    return {
      ...extracted,
      feeZat: quote.feeZat,
      expiryHeight: quote.expiryHeight,
      spentOutpoints: quote.spentOutpoints,
    };
  } finally {
    original.fill(0);
    signed.fill(0);
    combined?.fill(0);
    proved?.fill(0);
  }
}
