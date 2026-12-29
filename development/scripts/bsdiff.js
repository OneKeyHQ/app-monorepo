/* eslint-disable onekey/no-raw-error */
/* cspell:ignore BSDIFF BSDIFFZ Bsdiff lastoffset lastpos lastscan lenb lenf oldscore scsc */
const zlib = require('zlib');

const BSDIFFZ1_MAGIC = Buffer.from('BSDIFFZ1', 'ascii');
const BSDIFFZ1_HEADER_BYTES = 32;
const PATCH_ALGORITHM_BSDIFF_ZLIB_1 = 'bsdiff-zlib-1';

const MAX_PATCH_FILE_BYTES = 64 * 1024 * 1024;
const MAX_PATCH_INPUT_BYTES = 128 * 1024 * 1024;
const MAX_PATCH_OUTPUT_BYTES = 128 * 1024 * 1024;

/**
 * O(n) SA-IS (Suffix Array - Induced Sorting) over arbitrary integer alphabet.
 * Builds the suffix array of `s[0..n-1]` where `s[n-1] === 0` is the unique sentinel.
 */
function buildSuffixArrayInt(s, n, alphabetSize) {
  const sa = new Int32Array(n);
  if (n <= 1) {
    if (n === 1) sa[0] = 0;
    return sa;
  }

  // t[i] === 1 means S-type, 0 means L-type.
  const t = new Uint8Array(n);
  t[n - 1] = 1;
  for (let i = n - 2; i >= 0; i -= 1) {
    const cur = s[i];
    const next = s[i + 1];
    t[i] = cur < next || (cur === next && t[i + 1] === 1) ? 1 : 0;
  }

  const isLms = (i) => i > 0 && t[i] === 1 && t[i - 1] === 0;

  const bucketSizes = new Int32Array(alphabetSize);
  for (let i = 0; i < n; i += 1) {
    bucketSizes[s[i]] += 1;
  }

  const bucketStarts = new Int32Array(alphabetSize);
  const bucketEnds = new Int32Array(alphabetSize);
  const resetBuckets = () => {
    let sum = 0;
    for (let i = 0; i < alphabetSize; i += 1) {
      bucketStarts[i] = sum;
      sum += bucketSizes[i];
      bucketEnds[i] = sum;
    }
  };

  const induceSort = () => {
    // 1. Induce L-type suffixes left-to-right.
    for (let i = 0; i < n; i += 1) {
      const j = sa[i] - 1;
      if (j >= 0 && t[j] === 0) {
        const c = s[j];
        sa[bucketStarts[c]] = j;
        bucketStarts[c] += 1;
      }
    }
    // 2. Induce S-type suffixes right-to-left.
    let sum = 0;
    for (let i = 0; i < alphabetSize; i += 1) {
      sum += bucketSizes[i];
      bucketEnds[i] = sum;
    }
    for (let i = n - 1; i >= 0; i -= 1) {
      const j = sa[i] - 1;
      if (j >= 0 && t[j] === 1) {
        const c = s[j];
        bucketEnds[c] -= 1;
        sa[bucketEnds[c]] = j;
      }
    }
  };

  // Stage 1: Place LMS suffixes at bucket ends and induce sort.
  sa.fill(-1);
  resetBuckets();
  for (let i = 1; i < n; i += 1) {
    if (isLms(i)) {
      const c = s[i];
      bucketEnds[c] -= 1;
      sa[bucketEnds[c]] = i;
    }
  }
  induceSort();

  // Stage 2: Compact sorted LMS substrings and assign lexicographic names.
  let lmsCount = 0;
  for (let i = 0; i < n; i += 1) {
    if (isLms(sa[i])) {
      sa[lmsCount] = sa[i];
      lmsCount += 1;
    }
  }
  sa.fill(-1, lmsCount);

  let name = 0;
  let prev = -1;
  for (let i = 0; i < lmsCount; i += 1) {
    const pos = sa[i];
    let diff = false;
    if (prev === -1) {
      diff = true;
    } else {
      for (let d = 0; d < n; d += 1) {
        if (s[pos + d] !== s[prev + d] || t[pos + d] !== t[prev + d]) {
          diff = true;
          break;
        }
        if (d > 0 && (isLms(pos + d) || isLms(prev + d))) {
          break;
        }
      }
    }
    if (diff) {
      name += 1;
      prev = pos;
    }
    sa[lmsCount + (pos >> 1)] = name - 1;
  }

  // Extract reduced string s1 and LMS position mapping.
  const s1 = new Int32Array(lmsCount);
  const lmsPositions = new Int32Array(lmsCount);
  let j = 0;
  for (let i = lmsCount; i < n; i += 1) {
    if (sa[i] >= 0) {
      s1[j] = sa[i];
      j += 1;
    }
  }
  j = 0;
  for (let i = 1; i < n; i += 1) {
    if (isLms(i)) {
      lmsPositions[j] = i;
      j += 1;
    }
  }

  let sa1;
  if (name < lmsCount) {
    sa1 = buildSuffixArrayInt(s1, lmsCount, name);
  } else {
    sa1 = new Int32Array(lmsCount);
    for (let i = 0; i < lmsCount; i += 1) {
      sa1[s1[i]] = i;
    }
  }

  // Stage 3: Final induced sort from sorted LMS order.
  sa.fill(-1);
  resetBuckets();
  for (let i = lmsCount - 1; i >= 0; i -= 1) {
    const pos = lmsPositions[sa1[i]];
    const c = s[pos];
    bucketEnds[c] -= 1;
    sa[bucketEnds[c]] = pos;
  }
  induceSort();
  return sa;
}

/**
 * Build suffix array for byte buffer `oldBuf` (length n), returning Int32Array
 * of length n+1 where sa[0] === n (empty sentinel suffix).
 */
function buildSuffixArray(oldBuf) {
  const n = oldBuf.length;
  const s = new Uint16Array(n + 1);
  for (let i = 0; i < n; i += 1) {
    s[i] = oldBuf[i] + 1;
  }
  s[n] = 0;
  return buildSuffixArrayInt(s, n + 1, 257);
}

function matchLength(oldBuf, oldOffset, newBuf, newOffset) {
  const maxLen = Math.min(oldBuf.length - oldOffset, newBuf.length - newOffset);
  let i = 0;
  while (i < maxLen && oldBuf[oldOffset + i] === newBuf[newOffset + i]) {
    i += 1;
  }
  return i;
}

function compareSuffix(oldBuf, oldOffset, newBuf, newOffset) {
  const oldLen = oldBuf.length;
  const newLen = newBuf.length;
  const maxLen = Math.min(oldLen - oldOffset, newLen - newOffset);
  for (let i = 0; i < maxLen; i += 1) {
    const diff = oldBuf[oldOffset + i] - newBuf[newOffset + i];
    if (diff !== 0) return diff;
  }
  return oldLen - oldOffset < newLen - newOffset ? -1 : 0;
}

/**
 * Binary search suffix array `sa` (length oldBuf.length + 1) for longest prefix
 * match of `newBuf[newOffset..]`.
 */
function searchSuffixArray(sa, oldBuf, newBuf, newOffset) {
  let lo = 0;
  let hi = oldBuf.length;
  while (hi - lo >= 2) {
    const mid = (lo + hi) >>> 1;
    if (compareSuffix(oldBuf, sa[mid], newBuf, newOffset) < 0) {
      lo = mid;
    } else {
      hi = mid;
    }
  }
  const lenLo = matchLength(oldBuf, sa[lo], newBuf, newOffset);
  const lenHi = matchLength(oldBuf, sa[hi], newBuf, newOffset);
  return lenLo > lenHi
    ? { pos: sa[lo], len: lenLo }
    : { pos: sa[hi], len: lenHi };
}

function writeSignMagnitudeInt64LE(buf, offset, value) {
  const big = BigInt(value);
  const isNeg = big < 0n;
  const mag = isNeg ? -big : big;
  const encoded = isNeg ? mag | (1n << 63n) : mag;
  buf.writeBigUInt64LE(encoded, offset);
}

function readSignMagnitudeInt64LE(buf, offset) {
  const raw = buf.readBigUInt64LE(offset);
  const signBit = (raw >> 63n) & 1n;
  const mag = raw & 0x7f_ff_ff_ff_ff_ff_ff_ffn;
  return signBit === 1n ? -mag : mag;
}

/**
 * Create a BSDIFFZ1 patch transforming `oldBuf` into `newBuf`.
 */
function createBsdiffZ1Patch(oldBuf, newBuf) {
  const oldSize = oldBuf.length;
  const newSize = newBuf.length;
  if (oldSize > MAX_PATCH_INPUT_BYTES) {
    throw new Error(
      `BSDIFFZ1 input size (${oldSize}) exceeds limit (${MAX_PATCH_INPUT_BYTES})`,
    );
  }
  if (newSize > MAX_PATCH_OUTPUT_BYTES) {
    throw new Error(
      `BSDIFFZ1 target size (${newSize}) exceeds limit (${MAX_PATCH_OUTPUT_BYTES})`,
    );
  }

  const ctrlChunks = [];
  const diffChunks = [];
  const extraChunks = [];

  if (newSize > 0 && oldSize === 0) {
    const triple = Buffer.allocUnsafe(24);
    writeSignMagnitudeInt64LE(triple, 0, 0);
    writeSignMagnitudeInt64LE(triple, 8, newSize);
    writeSignMagnitudeInt64LE(triple, 16, 0);
    ctrlChunks.push(triple);
    extraChunks.push(newBuf);
  } else if (newSize > 0) {
    const sa = buildSuffixArray(oldBuf);
    let scan = 0;
    let len = 0;
    let pos = 0;
    let lastscan = 0;
    let lastpos = 0;
    let lastoffset = 0;

    while (scan < newSize) {
      let oldscore = 0;
      scan += len;
      for (let scsc = scan; scan < newSize; scan += 1) {
        const found = searchSuffixArray(sa, oldBuf, newBuf, scan);
        pos = found.pos;
        len = found.len;

        while (scsc < scan + len) {
          if (
            scsc + lastoffset < oldSize &&
            oldBuf[scsc + lastoffset] === newBuf[scsc]
          ) {
            oldscore += 1;
          }
          scsc += 1;
        }

        if ((len === oldscore && len !== 0) || len > oldscore + 8) {
          break;
        }

        if (
          scan + lastoffset < oldSize &&
          oldBuf[scan + lastoffset] === newBuf[scan]
        ) {
          oldscore -= 1;
        }
      }

      if (len !== oldscore || scan === newSize) {
        let s = 0;
        let sf = 0;
        let lenf = 0;
        for (let i = 0; lastscan + i < scan && lastpos + i < oldSize;) {
          if (oldBuf[lastpos + i] === newBuf[lastscan + i]) s += 1;
          i += 1;
          if (s * 2 - i > sf * 2 - lenf) {
            sf = s;
            lenf = i;
          }
        }

        let lenb = 0;
        if (scan < newSize) {
          let sb = 0;
          let sbf = 0;
          for (let i = 1; scan >= lastscan + i && pos >= i; i += 1) {
            if (oldBuf[pos - i] === newBuf[scan - i]) sb += 1;
            if (sb * 2 - i > sbf * 2 - lenb) {
              sbf = sb;
              lenb = i;
            }
          }
        }

        if (lastscan + lenf > scan - lenb) {
          const overlap = lastscan + lenf - (scan - lenb);
          let ss = 0;
          let lens = 0;
          let sBest = 0;
          for (let i = 0; i < overlap; i += 1) {
            if (
              newBuf[lastscan + lenf - overlap + i] ===
              oldBuf[lastpos + lenf - overlap + i]
            ) {
              ss += 1;
            }
            if (newBuf[scan - lenb + i] === oldBuf[pos - lenb + i]) {
              ss -= 1;
            }
            if (ss > sBest) {
              sBest = ss;
              lens = i + 1;
            }
          }
          lenf += lens - overlap;
          lenb -= lens;
        }

        if (lenf > 0) {
          const diffBlock = Buffer.allocUnsafe(lenf);
          for (let i = 0; i < lenf; i += 1) {
            diffBlock[i] = (newBuf[lastscan + i] - oldBuf[lastpos + i]) & 0xff;
          }
          diffChunks.push(diffBlock);
        }

        const copyLen = scan - lenb - (lastscan + lenf);
        if (copyLen > 0) {
          extraChunks.push(
            newBuf.subarray(lastscan + lenf, lastscan + lenf + copyLen),
          );
        }

        const isFinal = scan === newSize;
        const seekDelta = isFinal ? 0 : pos - lenb - (lastpos + lenf);
        const triple = Buffer.allocUnsafe(24);
        writeSignMagnitudeInt64LE(triple, 0, lenf);
        writeSignMagnitudeInt64LE(triple, 8, copyLen);
        writeSignMagnitudeInt64LE(triple, 16, seekDelta);
        ctrlChunks.push(triple);

        lastscan = scan - lenb;
        lastpos = pos - lenb;
        lastoffset = pos - scan;
      }
    }
  }

  const ctrlCompressed = zlib.deflateSync(Buffer.concat(ctrlChunks), {
    level: 9,
  });
  const diffCompressed = zlib.deflateSync(Buffer.concat(diffChunks), {
    level: 9,
  });
  const extraCompressed = zlib.deflateSync(Buffer.concat(extraChunks), {
    level: 9,
  });

  const header = Buffer.alloc(BSDIFFZ1_HEADER_BYTES);
  BSDIFFZ1_MAGIC.copy(header, 0);
  header.writeBigUInt64LE(BigInt(ctrlCompressed.length), 8);
  header.writeBigUInt64LE(BigInt(diffCompressed.length), 16);
  header.writeBigUInt64LE(BigInt(newSize), 24);

  return Buffer.concat([
    header,
    ctrlCompressed,
    diffCompressed,
    extraCompressed,
  ]);
}

function inflateBoundedExact(compressed, maxOutputLength, label) {
  if (compressed.length <= 0) {
    throw new Error(`Empty compressed ${label} stream`);
  }
  const result = zlib.inflateSync(compressed, {
    maxOutputLength: Math.max(1, maxOutputLength),
    info: true,
  });
  if (result.buffer.length > maxOutputLength) {
    throw new Error(
      `Inflated ${label} stream exceeds limit (${maxOutputLength} bytes)`,
    );
  }
  if (result.engine.bytesWritten !== compressed.length) {
    throw new Error(
      `Unconsumed trailing bytes in ${label} stream (${result.engine.bytesWritten} of ${compressed.length})`,
    );
  }
  return result.buffer;
}

/**
 * Apply a BSDIFFZ1 patch to `oldBuf` and verify strict bounds and trailing bytes.
 */
function applyBsdiffZ1Patch(oldBuf, patchBuf, limits = {}) {
  const maxPatchBytes = limits.maxPatchBytes ?? MAX_PATCH_FILE_BYTES;
  const maxInputBytes = limits.maxInputBytes ?? MAX_PATCH_INPUT_BYTES;
  const maxOutputBytes = limits.maxOutputBytes ?? MAX_PATCH_OUTPUT_BYTES;

  if (oldBuf.length > maxInputBytes) {
    throw new Error(`Patch input exceeds limit (${maxInputBytes})`);
  }
  if (patchBuf.length > maxPatchBytes) {
    throw new Error(`Patch size exceeds limit (${maxPatchBytes})`);
  }
  if (patchBuf.length < BSDIFFZ1_HEADER_BYTES) {
    throw new Error('Patch shorter than 32-byte header');
  }
  if (!patchBuf.subarray(0, 8).equals(BSDIFFZ1_MAGIC)) {
    throw new Error('Invalid BSDIFFZ1 magic');
  }

  const ctrlLenBig = patchBuf.readBigUInt64LE(8);
  const diffLenBig = patchBuf.readBigUInt64LE(16);
  const newSizeBig = patchBuf.readBigUInt64LE(24);
  if (
    ctrlLenBig > BigInt(maxPatchBytes) ||
    diffLenBig > BigInt(maxPatchBytes) ||
    newSizeBig > BigInt(maxOutputBytes)
  ) {
    throw new Error('BSDIFFZ1 header length exceeds limits');
  }
  const ctrlLen = Number(ctrlLenBig);
  const diffLen = Number(diffLenBig);
  const newSize = Number(newSizeBig);
  if (
    limits.expectedNewSize !== undefined &&
    newSize !== limits.expectedNewSize
  ) {
    throw new Error(
      `Patch header newSize (${newSize}) != expected targetSize (${limits.expectedNewSize})`,
    );
  }

  const ctrlStart = BSDIFFZ1_HEADER_BYTES;
  const diffStart = ctrlStart + ctrlLen;
  const extraStart = diffStart + diffLen;
  if (extraStart > patchBuf.length) {
    throw new Error('Patch stream offsets exceed patch size');
  }

  const ctrlMaxBytes = Math.min(maxPatchBytes, (newSize + 16) * 24);
  const ctrl = inflateBoundedExact(
    patchBuf.subarray(ctrlStart, diffStart),
    ctrlMaxBytes,
    'ctrl',
  );
  if (ctrl.length % 24 !== 0) {
    throw new Error('Control stream length not a multiple of 24');
  }
  const diff = inflateBoundedExact(
    patchBuf.subarray(diffStart, extraStart),
    newSize,
    'diff',
  );
  const extra = inflateBoundedExact(
    patchBuf.subarray(extraStart),
    newSize,
    'extra',
  );

  const out = Buffer.allocUnsafe(newSize);
  const oldSize = BigInt(oldBuf.length);
  let oldPos = 0n;
  let newPos = 0;
  let ctrlOffset = 0;
  let diffOffset = 0;
  let extraOffset = 0;

  while (ctrlOffset < ctrl.length) {
    const addLenBig = readSignMagnitudeInt64LE(ctrl, ctrlOffset);
    const copyLenBig = readSignMagnitudeInt64LE(ctrl, ctrlOffset + 8);
    const seekDeltaBig = readSignMagnitudeInt64LE(ctrl, ctrlOffset + 16);
    ctrlOffset += 24;

    if (addLenBig < 0n || copyLenBig < 0n) {
      throw new Error('Negative addLen or copyLen');
    }
    if (addLenBig > newSizeBig - BigInt(newPos)) {
      throw new Error('addLen exceeds remaining target bytes');
    }
    const addLen = Number(addLenBig);
    if (diffOffset + addLen > diff.length) {
      throw new Error('diff stream truncated');
    }
    if (addLen > 0) {
      if (oldPos < 0n || oldPos + addLenBig > oldSize) {
        throw new Error('oldPos out of bounds during add');
      }
      const oldBase = Number(oldPos);
      for (let i = 0; i < addLen; i += 1) {
        out[newPos + i] = (diff[diffOffset + i] + oldBuf[oldBase + i]) & 0xff;
      }
      newPos += addLen;
      diffOffset += addLen;
      oldPos += addLenBig;
    }

    if (copyLenBig > newSizeBig - BigInt(newPos)) {
      throw new Error('copyLen exceeds remaining target bytes');
    }
    const copyLen = Number(copyLenBig);
    if (extraOffset + copyLen > extra.length) {
      throw new Error('extra stream truncated');
    }
    if (copyLen > 0) {
      extra.copy(out, newPos, extraOffset, extraOffset + copyLen);
      newPos += copyLen;
      extraOffset += copyLen;
    }

    oldPos += seekDeltaBig;
    if (ctrlOffset < ctrl.length && (oldPos < 0n || oldPos > oldSize)) {
      throw new Error('oldPos out of bounds after seek');
    }
  }

  if (
    newPos !== newSize ||
    diffOffset !== diff.length ||
    extraOffset !== extra.length
  ) {
    throw new Error(
      'BSDIFFZ1 streams did not terminate at expected boundaries',
    );
  }
  return out;
}

module.exports = {
  BSDIFFZ1_MAGIC,
  BSDIFFZ1_HEADER_BYTES,
  PATCH_ALGORITHM_BSDIFF_ZLIB_1,
  MAX_PATCH_FILE_BYTES,
  MAX_PATCH_INPUT_BYTES,
  MAX_PATCH_OUTPUT_BYTES,
  createBsdiffZ1Patch,
  applyBsdiffZ1Patch,
};
