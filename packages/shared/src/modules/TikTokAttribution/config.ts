import { z } from 'zod';

const tiktokAppId = z
  .string()
  .regex(/^[1-9]\d{0,18}$/u)
  .refine((id) => id.length < 19 || id <= '9223372036854775807');

const platformConfig = z.object({
  // These are TikTok's SDK app credentials, not Marketing API access tokens.
  appIds: z.array(tiktokAppId).min(1),
  sdkAccessToken: z
    .string()
    .min(1)
    .max(1024)
    .refine((value) => !/\s/u.test(value)),
});

const configSchema = z.object({
  version: z.literal(1),
  enabled: z.literal(true),
  revision: z.number().int().nonnegative(),
  expiresAt: z.number().int().positive(),
  // Enabling this mode requires confirmation that the provider does not link
  // the reported data to people across companies without ATT authorization.
  measurementMode: z.literal('nonTrackingInstall'),
  ios: platformConfig.optional(),
  android: platformConfig.optional(),
});

export type ITikTokAttributionPlatform = 'ios' | 'android';

export function parseTikTokAttributionConfig({
  value,
  platform,
  now,
}: {
  value: unknown;
  platform: ITikTokAttributionPlatform;
  now: number;
}) {
  const result = configSchema.safeParse(value);
  if (!result.success || result.data.expiresAt <= now) {
    return undefined;
  }
  const account = result.data[platform];
  if (!account) {
    return undefined;
  }
  return {
    revision: result.data.revision,
    expiresAt: result.data.expiresAt,
    appIds: Array.from(new Set(account.appIds)),
    sdkAccessToken: account.sdkAccessToken,
  };
}
