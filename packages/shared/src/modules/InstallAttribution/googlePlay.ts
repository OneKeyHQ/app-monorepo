/* cspell:ignore gbraid gclid wbraid */
import {
  getInstallReferrerAsync,
  getInstallationTimeAsync,
  getLastUpdateTimeAsync,
} from 'expo-application';

import { defaultLogger } from '../../logger/logger';
import {
  INSTALL_REFERRER_INVITE_CODE_KEY,
  isInstallReferrerCaptureWindowClosed,
  pickInviteCodeFromReferrerValue,
} from '../../referralCode/installReferrerUtils';
import appStorage from '../../storage/appStorage';
import { getWebOpenAttribution } from '../../utils/webOpenInAppLinkCore';

import type { IWebOpenAttribution } from '../../utils/webOpenInAppLinkCore';

const REPORTED_STORAGE_KEY = 'install_attr_v1';
const MAX_INSTALL_AGE_MS = 7 * 24 * 60 * 60 * 1000;
const MAX_REFERRER_LENGTH = 2048;
const MAX_VALUE_LENGTH = 128;

const referrerFields = [
  ['click_id', 'clickId'],
  ['utm_campaign', 'utmCampaign'],
  ['utm_content', 'utmContent'],
  ['utm_id', 'utmId'],
  ['utm_medium', 'utmMedium'],
  ['utm_source', 'utmSource'],
  ['utm_term', 'utmTerm'],
] as const;

const googleClickIds = ['gclid', 'gbraid', 'wbraid'] as const;

type IParsedReferrer = Partial<IWebOpenAttribution> &
  Partial<
    Record<
      | (typeof referrerFields)[number][1]
      | (typeof googleClickIds)[number]
      | 'gadSource',
      string
    >
  >;

function getValidReferrerValue(value: string | null): string | undefined {
  const normalizedValue = value?.trim();
  if (!normalizedValue || normalizedValue.toLowerCase().includes('not set')) {
    return undefined;
  }
  return normalizedValue;
}

export interface IInstallAttributionSource {
  getInstallReferrer: () => Promise<string>;
  getInstallationTime: () => Promise<Date>;
  getLastUpdateTime: () => Promise<Date>;
}

/**
 * Lazily reads, then memoizes, the install facts both attribution consumers
 * need. `getInstallReferrerAsync` binds to the Play Store service over IPC, so
 * sharing one instance across a startup pass keeps it to a single bind even
 * when both consumers run. Each read still only happens if a consumer asks
 * for it, so an analytics report that is already handled keeps skipping the
 * store entirely.
 */
export function createInstallAttributionSource(): IInstallAttributionSource {
  let installReferrer: Promise<string> | undefined;
  let installationTime: Promise<Date> | undefined;
  let lastUpdateTime: Promise<Date> | undefined;
  return {
    getInstallReferrer: () => {
      installReferrer ??= getInstallReferrerAsync();
      return installReferrer;
    },
    getInstallationTime: () => {
      installationTime ??= getInstallationTimeAsync();
      return installationTime;
    },
    getLastUpdateTime: () => {
      lastUpdateTime ??= getLastUpdateTimeAsync();
      return lastUpdateTime;
    },
  };
}

/**
 * Reads a referrer string, retrying once against a decoded copy when the
 * first pass finds nothing and the raw value still looks percent-encoded —
 * some landing pages double-encode the value Play hands back.
 */
function readFromReferrer<T>({
  rawReferrer,
  read,
  isEmpty,
}: {
  rawReferrer: string;
  read: (searchParams: URLSearchParams) => T;
  isEmpty: (value: T) => boolean;
}): T {
  const boundedReferrer = rawReferrer.slice(0, MAX_REFERRER_LENGTH);
  const parsed = read(new URLSearchParams(boundedReferrer));
  if (!isEmpty(parsed) || !/%3D/i.test(boundedReferrer)) {
    return parsed;
  }
  try {
    return read(new URLSearchParams(decodeURIComponent(boundedReferrer)));
  } catch {
    return parsed;
  }
}

function completeAdParameters(raw: string): string {
  if (raw.length <= MAX_REFERRER_LENGTH) {
    return raw;
  }
  // Never treat a partial value as a complete Google Ads click ID.
  const end = raw.lastIndexOf('&', MAX_REFERRER_LENGTH);
  const tail = raw.slice(end + 1, MAX_REFERRER_LENGTH);
  if (!tail.includes('=')) {
    // A bare encoded query can contain several complete inner parameters.
    const separator = raw.lastIndexOf('%26', MAX_REFERRER_LENGTH);
    if (separator > end) {
      return raw.slice(0, separator);
    }
  }
  return raw.slice(0, Math.max(0, end));
}

function readCampaignFields(searchParams: URLSearchParams): IParsedReferrer {
  const parsed: IParsedReferrer = {};
  for (const [referrerField, eventField] of referrerFields) {
    const fieldValue = getValidReferrerValue(searchParams.get(referrerField));
    if (fieldValue) {
      parsed[eventField] = fieldValue.slice(0, MAX_VALUE_LENGTH);
    }
  }
  return parsed;
}

// Only bare segments can contain an encoded query. A direct value can
// legitimately contain escaped ampersands and equals signs.
function decodeAdSegments(query: string): URLSearchParams {
  const decoded = query.split('&').flatMap((segment) => {
    if (segment.includes('=') || !/%3D/i.test(segment)) {
      return [];
    }
    try {
      return [decodeURIComponent(segment)];
    } catch {
      return [];
    }
  });
  return new URLSearchParams(decoded.join('&'));
}

export function parseGooglePlayInstallReferrer(
  rawReferrer: string,
): IParsedReferrer {
  const complete = completeAdParameters(rawReferrer);
  const direct = new URLSearchParams(complete);
  const decoded = decodeAdSegments(complete);
  const readAdField = (key: string) =>
    getValidReferrerValue(direct.get(key)) ??
    getValidReferrerValue(decoded.get(key));
  // Accept only a complete, unambiguous pair. A legacy click_id alone is
  // campaign metadata and must not qualify an install without a source.
  const clickIds = [
    ...direct.getAll('click_id'),
    ...decoded.getAll('click_id'),
  ];
  const webIds = [
    ...direct.getAll('web_instance_id'),
    ...decoded.getAll('web_instance_id'),
  ];
  const web =
    clickIds.length === 1 && webIds.length === 1
      ? getWebOpenAttribution(clickIds[0], webIds[0])
      : undefined;
  const identifiers: IParsedReferrer = { ...web };
  for (const key of googleClickIds) {
    const id = readAdField(key);
    if (id) {
      identifiers[key] = id;
    }
  }
  const source = readAdField('gad_source');
  if (source) {
    identifiers.gadSource = source.slice(0, MAX_VALUE_LENGTH);
  }

  if (Object.keys(identifiers).length === 0) {
    return readFromReferrer({
      rawReferrer,
      read: readCampaignFields,
      isEmpty: (parsed) => Object.keys(parsed).length === 0,
    });
  }

  // Mixed Play referrers can put the ad tag and campaign in different
  // segments. Keep the existing bounds for campaign fields.
  const bounded = rawReferrer.slice(0, MAX_REFERRER_LENGTH);
  return {
    // A split percent escape can make the bounded tail undecodable.
    ...readCampaignFields(decoded),
    ...(bounded === complete
      ? {}
      : readCampaignFields(decodeAdSegments(bounded))),
    ...readCampaignFields(
      bounded === complete ? direct : new URLSearchParams(bounded),
    ),
    ...identifiers,
  };
}

/**
 * Pulls the referral invite code out of a Play referrer string. Organic
 * installs and ad-tagged installs whose custom params Google Ads replaced
 * both yield undefined, which is an ordinary outcome rather than an error.
 */
export function extractInviteCodeFromInstallReferrer(
  rawReferrer: string,
): string | undefined {
  return readFromReferrer({
    rawReferrer,
    read: (searchParams) =>
      pickInviteCodeFromReferrerValue(
        getValidReferrerValue(
          searchParams.get(INSTALL_REFERRER_INVITE_CODE_KEY),
        ),
      ),
    isEmpty: (code) => code === undefined,
  });
}

async function markAttributionHandled(): Promise<void> {
  await appStorage.setItem(REPORTED_STORAGE_KEY, '1');
}

function isRecentInstall(installationTime: Date): boolean {
  return Date.now() - installationTime.getTime() <= MAX_INSTALL_AGE_MS;
}

/**
 * Reads the invite code carried by this install's referrer, plus the install
 * timestamp the auto-fill TTL is measured from.
 *
 * Only a fresh install is eligible. Android's package info keeps the first
 * install time across updates and moves the last update time, so the two
 * differ exactly when this installation has been upgraded — an existing user
 * reaching this version through an update, who is skipped without binding the
 * Play Store service. This check is the Android half of the FIRST-LAUNCH
 * CONTRACT (`installInviteCodeCapture.ts`); do not drop it or read the
 * referrer before it.
 *
 * `isKnownFreshInstall` skips the check for an install an earlier launch
 * already judged fresh and left pending: an app update since then moves the
 * last update time, but it is still the same fresh install being retried.
 * `onFreshInstall` runs once the check has judged this install fresh and
 * before Play is asked, so the caller can persist that judgement even when
 * the referrer read then fails.
 *
 * Deliberately separate from `reportGooglePlayInstallAttribution`: that one is
 * an analytics one-shot gated on a 7-day install-age window, while an invite
 * code stays useful for much longer and must survive until it is bound or
 * expires.
 */
export async function readGooglePlayInviteCodeAttribution(
  source: IInstallAttributionSource = createInstallAttributionSource(),
  {
    isKnownFreshInstall = false,
    onFreshInstall,
  }: {
    isKnownFreshInstall?: boolean;
    onFreshInstall?: () => Promise<void>;
  } = {},
): Promise<{
  code: string | undefined;
  installedAt: number;
  hasReferrer: boolean;
  isExistingInstall: boolean;
}> {
  const [installationTime, lastUpdateTime] = await Promise.all([
    source.getInstallationTime(),
    source.getLastUpdateTime(),
  ]);
  // `!==` rather than `>`: a fresh install has identical times, and a clock
  // set back between install and update must not make an update look fresh.
  if (
    !isKnownFreshInstall &&
    lastUpdateTime.getTime() !== installationTime.getTime()
  ) {
    return {
      code: undefined,
      installedAt: installationTime.getTime(),
      hasReferrer: false,
      isExistingInstall: true,
    };
  }
  if (!isKnownFreshInstall) {
    await onFreshInstall?.();
  }
  let rawReferrer: string;
  try {
    rawReferrer = await source.getInstallReferrer();
  } catch (error) {
    // A Play error leaves the capture pending for the next launch, but only
    // while Play could still serve the referrer. Past its window (or on a
    // device whose Play never answers) treat it as an empty referrer, which
    // `isInstallReferrerCaptureFinal` settles, instead of binding the Play
    // service on every launch forever.
    if (
      !isInstallReferrerCaptureWindowClosed({
        installedAt: installationTime.getTime(),
      })
    ) {
      throw error;
    }
    rawReferrer = '';
  }
  return {
    code: rawReferrer
      ? extractInviteCodeFromInstallReferrer(rawReferrer)
      : undefined,
    installedAt: installationTime.getTime(),
    // Play answered OK but handed back an empty string. Every genuine failure
    // rejects instead, so this is the one ambiguous outcome: it may be a
    // transient store hiccup rather than a definitive "no referrer".
    hasReferrer: Boolean(rawReferrer),
    isExistingInstall: false,
  };
}

export async function reportGooglePlayInstallAttribution(
  source: IInstallAttributionSource = createInstallAttributionSource(),
  installationId?: string,
): Promise<void> {
  if (await appStorage.getItem(REPORTED_STORAGE_KEY)) {
    return;
  }

  const installationTime = await source.getInstallationTime();
  if (!isRecentInstall(installationTime)) {
    await markAttributionHandled();
    return;
  }

  const rawReferrer = await source.getInstallReferrer();
  if (!rawReferrer) {
    return;
  }

  const referrer = parseGooglePlayInstallReferrer(rawReferrer);
  const hasGoogleClickId = googleClickIds.some((key) => referrer[key]);
  const hasWebAttribution = Boolean(
    referrer.web_instance_id && referrer.click_id,
  );
  if (!referrer.utmSource && !hasGoogleClickId && !hasWebAttribution) {
    return;
  }

  if (hasGoogleClickId || hasWebAttribution) {
    if (!installationId) {
      return;
    }
    // A lost acknowledgement or failed marker write can replay this install.
    const installedAt = installationTime.getTime();
    const prefix = hasGoogleClickId
      ? 'google_ads_install_attr'
      : 'web_install_attr';
    await defaultLogger.app.install.reportGooglePlayInstallAttribution({
      ...referrer,
      $insertId: `${prefix}:${installationId}:${installedAt}`,
      $timestamp: installedAt,
    });
  } else {
    await defaultLogger.app.install.reportGooglePlayInstallAttribution(
      referrer,
    );
  }
  await markAttributionHandled();
}
