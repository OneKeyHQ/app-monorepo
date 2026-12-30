import { validateSnapshot } from '@onekeyfe/react-native-native-list';

import type {
  NativeListSnapshot,
  RowModel,
  ValueTextSegment,
} from '@onekeyfe/react-native-native-list';

export const MAX_NATIVE_LIST_TEXT_LENGTH = 4096;

export function truncateNativeListText(text: string): string {
  if (typeof text !== 'string' || text.length <= MAX_NATIVE_LIST_TEXT_LENGTH)
    return text;
  let end = MAX_NATIVE_LIST_TEXT_LENGTH;
  // NativeList counts UTF-16 code units; avoid cutting a surrogate pair.
  if (/^[\uD800-\uDBFF]$/.test(text[end - 1])) end -= 1;
  return text.slice(0, end);
}

function truncateSegments(segments?: readonly ValueTextSegment[]) {
  return segments?.map((segment) => ({
    ...segment,
    text: truncateNativeListText(segment.text),
  }));
}

function normalizeRowText(row: RowModel): RowModel {
  if (row.type === 'activity') {
    return {
      ...row,
      title: truncateNativeListText(row.title),
      description: row.description && truncateNativeListText(row.description),
      amounts: row.amounts?.map((amount) => ({
        ...amount,
        text: truncateNativeListText(amount.text),
        secondaryText:
          amount.secondaryText && truncateNativeListText(amount.secondaryText),
        textSegments: truncateSegments(amount.textSegments),
        secondaryTextSegments: truncateSegments(amount.secondaryTextSegments),
      })),
      badges: row.badges?.map((badge) => ({
        ...badge,
        text: truncateNativeListText(badge.text),
      })),
      fee: row.fee && {
        ...row.fee,
        label: row.fee.label && truncateNativeListText(row.fee.label),
        primary: truncateNativeListText(row.fee.primary),
        secondary:
          row.fee.secondary && truncateNativeListText(row.fee.secondary),
        primaryTextSegments: truncateSegments(row.fee.primaryTextSegments),
        secondaryTextSegments: truncateSegments(row.fee.secondaryTextSegments),
      },
    };
  }
  if (row.type === 'mediaTile') {
    return {
      ...row,
      title: truncateNativeListText(row.title),
      subtitle: row.subtitle && truncateNativeListText(row.subtitle),
      badge: row.badge && {
        ...row.badge,
        text: truncateNativeListText(row.badge.text),
      },
    };
  }
  return row;
}

export function prepareNativeListSnapshot(
  snapshot: NativeListSnapshot,
): NativeListSnapshot {
  // Normalize untrusted display text before NativeList serializes the snapshot.
  const normalized = {
    ...snapshot,
    rows: snapshot.rows.map((row) => {
      try {
        return normalizeRowText(row);
      } catch {
        // Leave malformed runtime values for the row validator to reject.
        return row;
      }
    }),
  };
  try {
    // The validator repairs what it can (for example it clears a malformed
    // image descriptor instead of rejecting the row), so hand its result on
    // rather than the rows as they came in.
    return validateSnapshot(normalized);
  } catch {
    const seenKeys = new Set<string>();
    // A row that fails NativeList's own contract must not hide its valid peers.
    const rows = normalized.rows.flatMap((row) => {
      if (seenKeys.has(row.key)) return [];
      try {
        const validated = validateSnapshot({ ...normalized, rows: [row] });
        seenKeys.add(row.key);
        return validated.rows;
      } catch {
        return [];
      }
    });
    return { ...normalized, rows };
  }
}
