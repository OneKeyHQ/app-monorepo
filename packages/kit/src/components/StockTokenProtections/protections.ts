// cspell:words tokenholder
import { parseUrl } from '@onekeyhq/shared/src/utils/uriUtils';
import type {
  IMarketStockTokenholderProtection,
  IMarketStockTokenholderProtectionType,
} from '@onekeyhq/shared/types/marketV2';

export const STOCK_TOKENHOLDER_PROTECTIONS_TITLE = 'Tokenholder Protections';

const STOCK_TOKENHOLDER_PROTECTION_LABELS: Record<
  IMarketStockTokenholderProtectionType,
  string
> = {
  real_asset_backing: 'Real Asset Backing',
  dividend_reinvestment: 'Dividend Reinvestment',
  security_interest_in_collateral: 'Security Interest in Collateral',
  bankruptcy_remote: 'Bankruptcy remote',
  daily_attestation_reports: 'Daily attestation reports',
  monthly_attestation_reports: 'Monthly attestation reports',
  proof_of_reserves: 'Proof of Reserves',
  proof_of_collateral: 'Proof of Collateral',
};

export interface IResolvedStockTokenholderProtection {
  type: IMarketStockTokenholderProtectionType;
  label: string;
  url?: string;
}

function isKnownProtectionType(
  type: string,
): type is IMarketStockTokenholderProtectionType {
  return Object.prototype.hasOwnProperty.call(
    STOCK_TOKENHOLDER_PROTECTION_LABELS,
    type,
  );
}

function getSafeHttpUrl(url?: unknown) {
  if (typeof url !== 'string') return undefined;
  const trimmed = url.trim();
  if (!trimmed) return undefined;
  const schema = parseUrl(trimmed)?.urlSchema;
  return schema === 'https' || schema === 'http' ? trimmed : undefined;
}

export function normalizeStockTokenholderProtections(
  protections?: IMarketStockTokenholderProtection[],
): IResolvedStockTokenholderProtection[] {
  if (!protections?.length) return [];

  const resolvedByType = new Map<
    IMarketStockTokenholderProtectionType,
    IResolvedStockTokenholderProtection
  >();

  for (const item of protections) {
    if (item && typeof item.type === 'string') {
      const rawType = item.type.trim();
      if (isKnownProtectionType(rawType)) {
        const url = getSafeHttpUrl(item.url);
        const existing = resolvedByType.get(rawType);
        if (!existing) {
          resolvedByType.set(rawType, {
            type: rawType,
            label: STOCK_TOKENHOLDER_PROTECTION_LABELS[rawType],
            ...(url ? { url } : undefined),
          });
        } else if (!existing.url && url) {
          existing.url = url;
        }
      }
    }
  }

  return Array.from(resolvedByType.values());
}

export function hasStockTokenholderProtections(
  protections?: IMarketStockTokenholderProtection[],
) {
  return normalizeStockTokenholderProtections(protections).length > 0;
}

export function formatStockTokenholderProtectionCount(count: number) {
  return `${count} ${count === 1 ? 'item' : 'items'}`;
}
