import type { ETranslations } from '../locale/enum/translations';

export type IMemoAddressPolicy = {
  /** Address prefixes that support memos (e.g. `['u1']` for Zcash shielded addresses). */
  supportedAddressPrefixes: readonly string[];
  /** Localized message key shown when a memo is paired with an unsupported address. */
  unsupportedMessageKey: ETranslations;
};

export type IMemoAddressPolicySettings = {
  withMemo?: boolean;
  memoAddressPolicy?: IMemoAddressPolicy;
};

/**
 * Returns whether the given recipient address supports memos under the chain's
 * `vaultSettings`:
 * - Chains without `withMemo`: `false`.
 * - Chains with `withMemo` and no `memoAddressPolicy`: `true`.
 * - Chains with `memoAddressPolicy`: `true` only when a non-empty address
 *   matches one of `supportedAddressPrefixes`.
 */
export function isMemoSupportedForAddress({
  vaultSettings,
  address,
}: {
  vaultSettings?: IMemoAddressPolicySettings | null;
  address?: string | null;
}): boolean {
  if (!vaultSettings?.withMemo) return false;
  const policy = vaultSettings.memoAddressPolicy;
  if (!policy) return true;
  const normalized = address?.trim();
  if (!normalized) return false;
  return policy.supportedAddressPrefixes.some((prefix) =>
    normalized.startsWith(prefix),
  );
}

/**
 * Returns the localized rejection message key when a non-empty memo is paired
 * with an address that does not support memos under `vaultSettings`.
 */
export function getUnsupportedMemoAddressMessageKey({
  vaultSettings,
  address,
  memo,
}: {
  vaultSettings?: IMemoAddressPolicySettings | null;
  address?: string | null;
  memo?: string | null;
}): ETranslations | undefined {
  if (!memo || !vaultSettings?.withMemo || !vaultSettings.memoAddressPolicy) {
    return undefined;
  }
  const normalized = address?.trim();
  if (!normalized) return undefined;
  if (isMemoSupportedForAddress({ vaultSettings, address: normalized })) {
    return undefined;
  }
  return vaultSettings.memoAddressPolicy.unsupportedMessageKey;
}
