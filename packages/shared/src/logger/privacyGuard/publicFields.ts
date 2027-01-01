// Values the guard cannot tell from private ones by shape. A field gets through
// because it is listed here, never because its value looks harmless.

// Fields that hold a token or protocol contract address, which is public. Add a
// field only when it can never hold an address of the user.
const PUBLIC_CONTRACT_FIELDS = new Set([
  'contractAddress',
  'tokenAddress',
  'tokenContract',
  'fromTokenAddress',
  'toTokenAddress',
  'stockTokenAddress',
  'builderAddress',
  'expectBuilderAddress',
]);

// The same for names too general to be public in every event.
const PUBLIC_CONTRACT_EVENT_FIELDS: Record<string, ReadonlySet<string>> = {
  // The contract address copied from a token page.
  dexCopyCA: new Set(['copiedContent']),
  // The id of a market token is its contract address.
  universalSearchClick: new Set(['itemId']),
  // The builder is the address that receives the builder fee.
  perpWebviewPlaceOrder: new Set(['b']),
  approveBuilderFee: new Set(['builder']),
};

// Fields that hold a transaction id, a checksum or a signature: `txid`,
// `swapTxHash`, `sha256`, `diffSignature`.
const HASH_FIELD =
  /(?:hash(?:es)?|tx_?ids?|sha_?(?:1|256|512)|checksum|digest|signature|commit_?id|utxokeys)$/i;

// A field that holds an address. On chains such as Aptos and Sui an address is
// 0x and 64 hex characters, the shape of a private key.
const ADDRESS_FIELD = /address(?:es)?$/i;

export function isPublicContractField(
  event: string,
  field: string | undefined,
): boolean {
  return (
    field !== undefined &&
    (PUBLIC_CONTRACT_FIELDS.has(field) ||
      (Object.prototype.hasOwnProperty.call(
        PUBLIC_CONTRACT_EVENT_FIELDS,
        event,
      ) &&
        PUBLIC_CONTRACT_EVENT_FIELDS[event].has(field)))
  );
}

export function isHashField(field: string | undefined): boolean {
  return field !== undefined && HASH_FIELD.test(field);
}

export function isAddressField(field: string | undefined): boolean {
  return field !== undefined && ADDRESS_FIELD.test(field);
}
