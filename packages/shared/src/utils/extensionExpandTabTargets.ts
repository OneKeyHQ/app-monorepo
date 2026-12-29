import { ETabHomeRoutes } from '../routes/tabHome';

export const walletExpandTabRoutes = {
  'approval-list': ETabHomeRoutes.TabHomeApprovalList,
  'bulk-send-addresses': ETabHomeRoutes.TabHomeBulkSendAddressesInput,
  'dust-sweep': ETabHomeRoutes.TabHomeDustSweep,
} as const;

export type IWalletExpandTabTarget = keyof typeof walletExpandTabRoutes;

export function isWalletExpandTabTarget(
  target: unknown,
): target is IWalletExpandTabTarget {
  return (
    typeof target === 'string' &&
    Object.prototype.hasOwnProperty.call(walletExpandTabRoutes, target)
  );
}

export function getWalletExpandTabIdentity(params: URLSearchParams | object) {
  const query = new URLSearchParams();
  const entries: [string, unknown][] =
    params instanceof URLSearchParams
      ? Array.from(params.entries())
      : Object.entries(params).filter(
          ([, value]: [string, unknown]) => value !== undefined,
        );
  for (const [key, value] of entries) {
    if (
      (typeof value !== 'string' &&
        typeof value !== 'number' &&
        typeof value !== 'boolean') ||
      value === '[object Object]' ||
      query.has(key)
    ) {
      return undefined;
    }
    query.set(key, String(value));
  }
  query.sort();
  return query.toString();
}

export function getEarnExpandTabRequest(pathAndQuery: string) {
  const queryStart = pathAndQuery.indexOf('?');
  if (queryStart === -1) return undefined;
  const path = pathAndQuery.slice(0, queryStart);
  if (
    path !== '/defi' &&
    !/^\/(earn|borrow)\/[^/]+\/[^/]+\/[^/]+$/.test(path)
  ) {
    return undefined;
  }

  const params = new URLSearchParams(pathAndQuery.slice(queryStart + 1));
  const openAt = Number(params.get('openAt'));
  if (!Number.isSafeInteger(openAt) || openAt <= 0) return undefined;
  const keys = Array.from(params.keys());
  if (new Set(keys).size !== keys.length) return undefined;
  params.delete('openAt');
  params.sort();
  return { identity: `${path}?${params}`, openAt, path, params };
}
