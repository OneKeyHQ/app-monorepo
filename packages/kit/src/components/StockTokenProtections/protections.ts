// cspell:words tokenholder
import { ETranslations } from '@onekeyhq/shared/src/locale';
import { parseUrl } from '@onekeyhq/shared/src/utils/uriUtils';
import type {
  IMarketStockTokenholderProtection,
  IMarketStockTokenholderProtectionType,
} from '@onekeyhq/shared/types/marketV2';

const STOCK_TOKENHOLDER_PROTECTION_LABEL_IDS: Record<
  IMarketStockTokenholderProtectionType,
  ETranslations
> = {
  real_asset_backing: ETranslations.stock_protection_real_asset_backing__title,
  dividend_reinvestment:
    ETranslations.stock_protection_dividend_reinvestment__title,
  security_interest_in_collateral:
    ETranslations.stock_protection_security_interest_in_collateral__title,
  bankruptcy_remote: ETranslations.stock_protection_bankruptcy_remote__title,
  daily_attestation_reports:
    ETranslations.stock_protection_daily_attestation_reports__title,
  monthly_attestation_reports:
    ETranslations.stock_protection_monthly_attestation_reports__title,
  proof_of_reserves: ETranslations.stock_protection_proof_of_reserves__title,
  proof_of_collateral:
    ETranslations.stock_protection_proof_of_collateral__title,
};

export interface IResolvedStockTokenholderProtection {
  type: IMarketStockTokenholderProtectionType;
  labelId: ETranslations;
  url?: string;
}

function isKnownProtectionType(
  type: string,
): type is IMarketStockTokenholderProtectionType {
  return Object.prototype.hasOwnProperty.call(
    STOCK_TOKENHOLDER_PROTECTION_LABEL_IDS,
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
            labelId: STOCK_TOKENHOLDER_PROTECTION_LABEL_IDS[rawType],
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
