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
// - unseen: the node cannot tell: the block would be newer than what it has seen,
//   or it did not show the block that sits in its place.
// - unreadable: the reference is not one any chain accepts.
export type ITronRefBlockState = 'own' | 'foreign' | 'unseen' | 'unreadable';

// A chain remembers one block per value of the two referenced height bytes.
const REF_BLOCK_WINDOW = 65_536;
const BLOCK_INTERVAL_MS = 3000;
// How far a node with a fresh head is taken to lag behind its chain: an hour of
// blocks.
const NODE_LAG_MARGIN_BLOCKS = 1200;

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
  now,
}: {
  // As a DApp sends it: nothing about its shape is taken for granted.
  encodedTx: {
    raw_data?: { ref_block_bytes?: unknown; ref_block_hash?: unknown } | null;
  };
  // The block at `height`, or the head when no height is given.
  getBlock: (height?: number) => Promise<ITronBlockRef | undefined>;
  // The time, in ms, from a clock known not to run late: with one that does, a
  // stale head looks fresh. Undefined when there is no such clock.
  now: number | undefined;
}): Promise<ITronRefBlockState> {
  const { ref_block_bytes: refBlockBytes, ref_block_hash: refBlockHash } =
    encodedTx.raw_data ?? {};
  if (
    typeof refBlockBytes !== 'string' ||
    typeof refBlockHash !== 'string' ||
    !REF_BLOCK_BYTES_PATTERN.test(refBlockBytes) ||
    !REF_BLOCK_HASH_PATTERN.test(refBlockHash)
  ) {
    return 'unreadable';
  }

  const head = await getBlock();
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
    // Only the block at that height tells what the chain has in that place: a
    // node that does not show it has ruled nothing out.
    if (!isBlockAt(referenced, height)) {
      return 'unseen';
    }
  }
  if (
    referenced?.id.slice(16, 32).toLowerCase() === refBlockHash.toLowerCase()
  ) {
    return 'own';
  }

  // Another block sits where the referenced one would be. That rules the
  // chain out unless the referenced block is one the node has yet to see: the
  // next one with those height bytes, `ahead` blocks past the head. A node is
  // taken to miss the blocks made since its head, and a margin on top. Without
  // the time there is no telling how many that is.
  if (now === undefined) {
    return 'unseen';
  }
  const ahead = REF_BLOCK_WINDOW - behind;
  const headAgeBlocks = Math.max(
    0,
    Math.floor((now - head.timestamp) / BLOCK_INTERVAL_MS),
  );
  // A head that does not say when it was made bounds nothing.
  if (
    Number.isNaN(headAgeBlocks) ||
    ahead <= headAgeBlocks + NODE_LAG_MARGIN_BLOCKS
  ) {
    return 'unseen';
  }
  return 'foreign';
}
