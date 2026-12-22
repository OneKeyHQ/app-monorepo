import type {
  IDirectInstallAttributionParams,
  IDirectInstallChannel,
} from '../../logger/scopes/app/scenes/install';

export type { IDirectInstallChannel };
export type IDesktopDirectInstallChannel = Exclude<
  IDirectInstallChannel,
  'apk'
>;

export const MAX_DIRECT_INSTALL_AGE_MS = 7 * 24 * 60 * 60 * 1000;
export const MAX_DIRECT_INSTALL_CLOCK_SKEW_MS = 60 * 60 * 1000;

export const DIRECT_INSTALL_UTM_SOURCE = 'official_website';
export const DIRECT_INSTALL_UTM_MEDIUM = 'direct_download';
export const DIRECT_INSTALL_ATTRIBUTION_SOURCE =
  'direct_install_inferred' as const;

export const VALID_DIRECT_INSTALL_CHANNELS: ReadonlySet<IDirectInstallChannel> =
  new Set<IDirectInstallChannel>(['win', 'macosARM', 'macosX86', 'apk']);

export const VALID_DESKTOP_DIRECT_CHANNELS: ReadonlySet<IDesktopDirectInstallChannel> =
  new Set<IDesktopDirectInstallChannel>(['win', 'macosARM', 'macosX86']);

export type IDirectInstallPendingRecord<
  TChannel extends IDirectInstallChannel = IDirectInstallChannel,
> = {
  schemaVersion: 1;
  status: 'pending';
  channel: TChannel;
  installedAt: number;
  insertId: string;
};

export type IDirectInstallSettledRecord<
  TChannel extends IDirectInstallChannel = IDirectInstallChannel,
> = {
  schemaVersion: 1;
  status: 'reported' | 'skipped';
  channel?: TChannel;
};

export type IDirectInstallAttributionRecord<
  TChannel extends IDirectInstallChannel = IDirectInstallChannel,
> =
  | IDirectInstallPendingRecord<TChannel>
  | IDirectInstallSettledRecord<TChannel>;

export function isValidDirectInstallChannel<
  TChannel extends IDirectInstallChannel = IDirectInstallChannel,
>(
  value: unknown,
  allowed: ReadonlySet<TChannel> = VALID_DIRECT_INSTALL_CHANNELS as ReadonlySet<TChannel>,
): value is TChannel {
  return typeof value === 'string' && allowed.has(value as TChannel);
}

export function isWithinDirectInstallWindow(
  installedAt: number,
  now: number,
): boolean {
  return (
    Number.isFinite(installedAt) &&
    installedAt > 0 &&
    now - installedAt <= MAX_DIRECT_INSTALL_AGE_MS &&
    installedAt - now <= MAX_DIRECT_INSTALL_CLOCK_SKEW_MS
  );
}

export function parseDirectInstallRecord<
  TChannel extends IDirectInstallChannel = IDirectInstallChannel,
>(
  raw: string,
  {
    allowedChannels = VALID_DIRECT_INSTALL_CHANNELS as ReadonlySet<TChannel>,
    requireChannelOnSettled = false,
  }: {
    allowedChannels?: ReadonlySet<TChannel>;
    requireChannelOnSettled?: boolean;
  } = {},
): IDirectInstallAttributionRecord<TChannel> | 'invalid' {
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return 'invalid';
  }
  if (!parsed || typeof parsed !== 'object') {
    return 'invalid';
  }
  const obj = parsed as Record<string, unknown>;
  if (obj.schemaVersion !== 1) {
    return 'invalid';
  }
  if (obj.status === 'reported' || obj.status === 'skipped') {
    if (obj.channel !== undefined) {
      if (!isValidDirectInstallChannel(obj.channel, allowedChannels)) {
        return 'invalid';
      }
      return {
        schemaVersion: 1,
        status: obj.status,
        channel: obj.channel,
      };
    }
    if (requireChannelOnSettled) {
      return 'invalid';
    }
    return { schemaVersion: 1, status: obj.status };
  }
  if (
    obj.status === 'pending' &&
    isValidDirectInstallChannel(obj.channel, allowedChannels) &&
    typeof obj.installedAt === 'number' &&
    Number.isFinite(obj.installedAt) &&
    obj.installedAt > 0 &&
    typeof obj.insertId === 'string' &&
    obj.insertId.length > 0 &&
    obj.insertId.length <= 128
  ) {
    return {
      schemaVersion: 1,
      status: 'pending',
      channel: obj.channel,
      installedAt: obj.installedAt,
      insertId: obj.insertId,
    };
  }
  return 'invalid';
}

export function createPendingDirectInstallRecord<
  TChannel extends IDirectInstallChannel,
>({
  channel,
  installedAt,
  id,
}: {
  channel: TChannel;
  installedAt: number;
  id: string;
}): IDirectInstallPendingRecord<TChannel> {
  return {
    schemaVersion: 1,
    status: 'pending',
    channel,
    installedAt,
    insertId: `direct_install:${id}`,
  };
}

export function buildDirectInstallEventParams(
  record: Pick<
    IDirectInstallPendingRecord,
    'channel' | 'installedAt' | 'insertId'
  >,
): IDirectInstallAttributionParams {
  return {
    utmSource: DIRECT_INSTALL_UTM_SOURCE,
    utmMedium: DIRECT_INSTALL_UTM_MEDIUM,
    attributionSource: DIRECT_INSTALL_ATTRIBUTION_SOURCE,
    installChannel: record.channel,
    $insertId: record.insertId,
    $timestamp: record.installedAt,
  };
}
