import { Buffer } from 'buffer';

import { z } from 'zod';

import { OneKeyLocalError } from '@onekeyhq/shared/src/errors';
import appStorage from '@onekeyhq/shared/src/storage/appStorage';
import type { IDeviceResponseResult } from '@onekeyhq/shared/types/device';

import type { IPortfolioServerSubmitPayload } from './serviceHardwarePortfolioSyncUtils';

const preview = z.object({
  scene: z.enum(['home', 'portfolio']),
  url: z.string().url().startsWith('https://'),
});
const theme = z.object({
  guid: z.string().regex(/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/),
  name: z.string().min(1),
  version: z.string().min(1),
  portfolio_gradient: z.boolean(),
  category: z.enum(['colors', 'featured']),
  previews: z
    .array(preview)
    .length(2)
    .refine((items) => items[0].scene !== items[1].scene),
});
export const themeCatalog = z
  .array(theme)
  .refine(
    (items) => new Set(items.map((item) => item.guid)).size === items.length,
  );
export type IHardwareTheme = z.infer<typeof theme>;
type IPackage = { packageBase64: string };
export type IThemeBundle = {
  theme: IPackage | null;
  portfolio: IPackage | null;
};
export type IBundleResult = {
  themeGuid: string | null;
  portfolioStatus: 'updated' | 'stale' | 'not-requested' | 'unconfirmed';
};
export type IThemeBundleSdk = {
  deviceApplyThemeBundle?: (
    connectId: string,
    params: IThemeBundle & {
      guid: string;
      version?: string;
      portfolioGradient?: boolean;
      expectedPortfolioHash?: string;
    },
  ) => Promise<IDeviceResponseResult<IBundleResult>>;
};

export function themePackRequest(
  item: IHardwareTheme,
  snapshot?: IPortfolioServerSubmitPayload,
) {
  return {
    ...snapshot,
    guid: item.guid,
    portfolio_gradient: item.portfolio_gradient,
  };
}

function parsePackage(value: unknown, maxBytes: number): IPackage {
  const result = z
    .object({
      packageBase64: z
        .string()
        .min(1)
        .max(Math.ceil(maxBytes / 3) * 4),
    })
    .strict()
    .safeParse(value);
  if (result.success) {
    const { packageBase64 } = result.data;
    const bytes = Buffer.from(packageBase64, 'base64');
    if (
      bytes.length <= maxBytes &&
      bytes.length > 0 &&
      bytes.toString('base64') === packageBase64
    )
      return result.data;
  }
  throw new OneKeyLocalError('Invalid signed package');
}

export function parseThemeBundle(
  data: unknown,
  hasSnapshot: boolean,
): IThemeBundle {
  if (
    !data ||
    typeof data !== 'object' ||
    !('theme' in data) ||
    !('portfolio' in data) ||
    Object.keys(data).length !== 2 ||
    (!hasSnapshot && data.portfolio !== null)
  )
    throw new OneKeyLocalError('Invalid theme bundle');
  return {
    theme: parsePackage(data.theme, 1536 * 1024),
    portfolio: hasSnapshot ? parsePackage(data.portfolio, 64 * 1024) : null,
  };
}

export function portfolioPayloadHash(packageBase64: string) {
  const bytes = Buffer.from(packageBase64, 'base64');
  // Package payload hash, also readable from the installed Portfolio file.
  return bytes.length >= 0x5f_90 && bytes.toString('ascii', 0, 4) === 'OKPP'
    ? bytes.toString('hex', 0x2_00, 0x2_40)
    : undefined;
}

export type IThemeSnapshot = {
  walletId: string;
  indexedAccountId: string;
  deviceId: string;
  contentHash: string;
  portfolio: IPortfolioServerSubmitPayload;
};

const memory = new Map<string, IThemeSnapshot>();
const keyFor = (deviceId: string) => `hardware-theme-snapshot-${deviceId}`;

export async function storeThemeSnapshot(
  deviceId: string,
  value?: IThemeSnapshot,
) {
  if (value) memory.set(deviceId, value);
  else memory.delete(deviceId);
  try {
    if (
      await appStorage.secureStorage.supportSecureStorageWithoutInteraction()
    ) {
      if (value)
        await appStorage.secureStorage.setSecureItem(
          keyFor(deviceId),
          JSON.stringify(value),
        );
      else await appStorage.secureStorage.removeSecureItem(keyFor(deviceId));
    }
  } catch {
    // Never fall back to persisting balances in plaintext.
  }
}

export async function loadThemeSnapshot(
  deviceId: string,
): Promise<IThemeSnapshot | undefined> {
  const current = memory.get(deviceId);
  if (current) return current;
  try {
    if (
      await appStorage.secureStorage.supportSecureStorageWithoutInteraction()
    ) {
      const raw = await appStorage.secureStorage.getSecureItem(
        keyFor(deviceId),
      );
      if (raw) return JSON.parse(raw) as IThemeSnapshot;
    }
  } catch {
    return undefined;
  }
}
