import { normalizePerpsAccountAddress } from '@onekeyhq/shared/src/utils/perpsUtils';

export { normalizePerpsAccountAddress };

export function createPerpsAccountCleanupFilter(
  nextAccountAddress?: string | null,
) {
  const next = normalizePerpsAccountAddress(nextAccountAddress);
  return ({ accountAddress }: { accountAddress?: string }) =>
    !next ||
    Boolean(
      accountAddress && normalizePerpsAccountAddress(accountAddress) !== next,
    );
}
