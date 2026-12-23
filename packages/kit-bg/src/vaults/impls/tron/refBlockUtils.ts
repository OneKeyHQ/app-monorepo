export type ITronBlockRef = {
  number: number;
  // 8-byte height followed by 24 bytes of the block hash, as hex.
  id: string;
  // When the block was made, in ms.
  timestamp: number;
};

// What a chain's node can say of the block a transaction references.
// - own: the chain has that block, the transaction was built on it.
// - foreign: the chain has another block in its place, the transaction was not built on it.
// - unseen: the node cannot tell: the block may be one it has yet to see, or one of
//   another fork, or it did not show the block that sits in its place.
// - unreadable: the reference is not one any chain accepts.
export type ITronRefBlockState = 'own' | 'foreign' | 'unseen' | 'unreadable';

// A chain remembers one block per value of the two referenced height bytes.
const REF_BLOCK_WINDOW = 65_536;
const BLOCK_INTERVAL_MS = 3000;

const REF_BLOCK_BYTES_PATTERN = /^[0-9a-f]{4}$/i;
const REF_BLOCK_HASH_PATTERN = /^[0-9a-f]{16}$/i;
const BLOCK_ID_PATTERN = /^[0-9a-f]{64}$/i;

// Whether `block` is the block at `height`, by its number and by the height
// its id starts with.
const isBlockAt = (
  block: ITronBlockRef | undefined,
  height: number,
): block is ITronBlockRef =>
  block?.number === height &&
  BLOCK_ID_PATTERN.test(block.id) &&
  parseInt(block.id.slice(0, 16), 16) === height;

// A TRON transaction carries no chain id: what ties it to a chain is the block
// it references, by the low two bytes of the height (ref_block_bytes) and bytes
// 8..16 of the block id (ref_block_hash). A chain refuses a transaction whose
// reference is not one of its own recent blocks.
export async function getTronTxRefBlockState({
  encodedTx,
  getBlock,
}: {
  // As a DApp sends it: nothing about its shape is taken for granted.
  encodedTx: {
    raw_data?: {
      ref_block_bytes?: unknown;
      ref_block_hash?: unknown;
      expiration?: unknown;
    } | null;
  };
  // The block at a height, the latest irreversible one, or the head by default.
  getBlock: (at?: number | 'finalized') => Promise<ITronBlockRef | undefined>;
}): Promise<ITronRefBlockState> {
  const {
    ref_block_bytes: refBlockBytes,
    ref_block_hash: refBlockHash,
    expiration,
  } = encodedTx.raw_data ?? {};
  if (
    typeof refBlockBytes !== 'string' ||
    typeof refBlockHash !== 'string' ||
    !REF_BLOCK_BYTES_PATTERN.test(refBlockBytes) ||
    !REF_BLOCK_HASH_PATTERN.test(refBlockHash)
  ) {
    return 'unreadable';
  }

  // The irreversible block is asked for ahead of the referenced one: a block read
  // after it, at or below its height, is one the chain keeps. It is only needed to
  // rule the chain out: without it the chain can still know the block as its own.
  const [head, solid] = await Promise.all([
    getBlock(),
    getBlock('finalized').catch(() => undefined),
  ]);
  if (!head || !isBlockAt(head, head.number)) {
    return 'unseen';
  }
  // The latest block at or below the head whose height ends in the referenced bytes.
  const behind =
    (((head.number - parseInt(refBlockBytes, 16)) % REF_BLOCK_WINDOW) +
      REF_BLOCK_WINDOW) %
    REF_BLOCK_WINDOW;
  const height = head.number - behind;
  let referenced: ITronBlockRef | undefined;
  if (behind === 0) {
    referenced = head;
  } else if (height >= 0) {
    referenced = await getBlock(height);
  }
  // Only the block at that height tells what the chain has in that place: a
  // node that does not show it has ruled nothing out.
  if (!isBlockAt(referenced, height)) {
    return 'unseen';
  }
  if (
    referenced.id.slice(16, 32).toLowerCase() === refBlockHash.toLowerCase()
  ) {
    return 'own';
  }

  // Another block sits where the referenced one would be. That tells nothing
  // while it can still be replaced: the node may be on a fork that its chain
  // drops, however long. A block is irreversible once 70% of the producers have
  // built past it, so on a minority's fork the irreversible height stands still.
  // The head was not read after it, so it never counts.
  if (
    behind === 0 ||
    !solid ||
    !isBlockAt(solid, solid.number) ||
    height > solid.number
  ) {
    return 'unseen';
  }
  // It rules the chain out, unless the referenced block is the next one with
  // those height bytes and the node has yet to see it. How far the node lags is
  // not known. But each block is made an interval after the one before it at the
  // earliest, and a chain refuses a transaction whose expiration is not past the
  // time of its head. One that expires by then is never valid there.
  const nextMadeAt =
    solid.timestamp +
    (height + REF_BLOCK_WINDOW - solid.number) * BLOCK_INTERVAL_MS;
  const isExpiredByThen =
    typeof expiration === 'number' &&
    Number.isSafeInteger(expiration) &&
    Number.isSafeInteger(nextMadeAt) &&
    expiration <= nextMadeAt;
  return isExpiredByThen ? 'foreign' : 'unseen';
}
