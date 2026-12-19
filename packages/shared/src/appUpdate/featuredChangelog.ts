import semver from 'semver';

import { ENotificationPushMessageMode } from '../../types/notification';
import { ONEKEY_APP_DEEP_LINK_NAME } from '../consts/deeplinkConsts';
import platformEnv from '../platformEnv';

export interface IFeaturedItem {
  ctaAction?: 'next';
  title?: string;
  description?: string;
  mediaUrl: string;
  // Auto-detected by backend from uploaded file MIME type
  mediaType: 'image' | 'video';
  // CTA text — falls back to "Done" when absent
  ctaText?: string;
  // CTA action — same pattern as IWalletBanner. When `mode` is set, `payload`
  // carries the URL/payload string and is dispatched via parseNotificationPayload.
  // When `mode` is absent, `href` + `hrefType` drive a simpler external/internal split.
  href?: string;
  hrefType?: 'internal' | 'external';
  mode?: ENotificationPushMessageMode;
  payload?: string;
}

export interface IFeaturedChangelog {
  version: string; // Target version, e.g. "6.1.0"
  features: IFeaturedItem[]; // 1-3 items, ordered by priority
}

export function hasFeaturedChangelog(
  featuredChangelog: IFeaturedChangelog | null | undefined,
): featuredChangelog is IFeaturedChangelog {
  return (
    !!featuredChangelog &&
    Array.isArray(featuredChangelog.features) &&
    featuredChangelog.features.length > 0
  );
}

export type IFeaturedChangelogsByVersion = Record<
  string,
  IFeaturedChangelog | null
>;

interface IFeaturedChangelogState {
  featuredChangelog?: IFeaturedChangelog | null;
  featuredChangelogs?: IFeaturedChangelogsByVersion | null;
  latestVersion?: string;
  jsBundleVersion?: string;
}

function hasOwnVersion(
  featuredChangelogs: IFeaturedChangelogsByVersion,
  version: string,
): boolean {
  return Object.prototype.hasOwnProperty.call(featuredChangelogs, version);
}

// An explicit `null` entry means the cards were removed and must not fall back
// to the legacy slot.
function lookupFeaturedChangelog(
  state: IFeaturedChangelogState | null | undefined,
  version: string,
): IFeaturedChangelog | null | undefined {
  const featuredChangelogs = state?.featuredChangelogs;
  if (featuredChangelogs && hasOwnVersion(featuredChangelogs, version)) {
    return featuredChangelogs[version] ?? null;
  }
  const legacy = state?.featuredChangelog;
  return legacy && getLegacyFeaturedChangelogKey(state) === version
    ? legacy
    : undefined;
}

export function getFeaturedChangelogForVersion(
  state: IFeaturedChangelogState | null | undefined,
  version: string | undefined,
): IFeaturedChangelog | undefined {
  if (!version) return undefined;
  const featuredChangelog = lookupFeaturedChangelog(state, version);
  return hasFeaturedChangelog(featuredChangelog)
    ? featuredChangelog
    : undefined;
}

/**
 * Storage key of the cards for one install target. A full package is keyed by
 * its app version; an OTA (jsBundle) target by `version+jsBundleVersion`, so an
 * OTA of the installed app version never reads or overwrites the installed
 * package's cards.
 */
export function getFeaturedChangelogKey(
  version: string | undefined,
  jsBundleVersion?: string,
): string | undefined {
  if (!version) return undefined;
  return jsBundleVersion ? `${version}+${jsBundleVersion}` : version;
}

function getFeaturedChangelogTargetKey(
  version: string | undefined,
  jsBundleVersion: string | undefined,
): string | undefined {
  if (!jsBundleVersion) return version;
  const currentVersion = semver.valid(platformEnv.version);
  const targetVersion = semver.valid(version);
  // A stale bundle field must not change the key of a full-package release.
  return currentVersion &&
    targetVersion &&
    semver.eq(currentVersion, targetVersion)
    ? getFeaturedChangelogKey(version, jsBundleVersion)
    : version;
}

function getLegacyFeaturedChangelogKey(
  state: IFeaturedChangelogState | null | undefined,
): string | undefined {
  const version = state?.featuredChangelog?.version;
  return version && version === state?.latestVersion
    ? getFeaturedChangelogTargetKey(version, state.jsBundleVersion)
    : version;
}

/**
 * Cards for an entry point. Pre-install surfaces describe the pending update
 * target; post-install surfaces ("What's New", post-update popup) describe the
 * running app: its OTA bundle entry when one was stored (an explicit `null`
 * included), otherwise the app package's entry.
 */
export function getFeaturedChangelogForEntry(
  state: IFeaturedChangelogState | null | undefined,
  isPreInstall: boolean,
): IFeaturedChangelog | undefined {
  if (isPreInstall) {
    return getFeaturedChangelogForVersion(
      state,
      getFeaturedChangelogTargetKey(
        state?.latestVersion,
        state?.jsBundleVersion,
      ),
    );
  }
  const bundleKey = getFeaturedChangelogKey(
    platformEnv.version,
    platformEnv.bundleVersion,
  );
  const bundleChangelog = bundleKey
    ? lookupFeaturedChangelog(state, bundleKey)
    : undefined;
  if (bundleChangelog !== undefined) {
    return hasFeaturedChangelog(bundleChangelog) ? bundleChangelog : undefined;
  }
  return getFeaturedChangelogForVersion(state, platformEnv.version);
}

/**
 * Keys a write must keep: the installed package, the installed OTA bundle and
 * the update target. With MAX_FEATURED_CHANGELOG_VERSIONS = 3 they always fit.
 */
export function getFeaturedChangelogPriorityKeys(
  target: { version?: string; jsBundleVersion?: string } | undefined,
): Array<string | undefined> {
  return [
    getFeaturedChangelogKey(platformEnv.version),
    getFeaturedChangelogKey(platformEnv.version, platformEnv.bundleVersion),
    getFeaturedChangelogTargetKey(target?.version, target?.jsBundleVersion),
  ];
}

export const MAX_FEATURED_CHANGELOG_VERSIONS = 3;

function compareVersionsDesc(a: string, b: string): number {
  const validA = semver.valid(a);
  const validB = semver.valid(b);
  if (validA && validB) return semver.rcompare(validA, validB);
  if (validA) return -1;
  if (validB) return 1;
  return a < b ? 1 : -1;
}

/**
 * Builds the next `featuredChangelogs` map for a write: existing entries plus
 * `updates`, capped at MAX_FEATURED_CHANGELOG_VERSIONS. `priorityVersions`
 * (installed version, update target) are kept first; remaining slots go to the
 * newest other versions. The legacy slot is migrated only when it describes a
 * priority version, so a withdrawn release's cards are never carried over.
 */
export function buildFeaturedChangelogs(
  state: IFeaturedChangelogState | null | undefined,
  updates: IFeaturedChangelogsByVersion,
  priorityVersions: Array<string | undefined>,
): IFeaturedChangelogsByVersion {
  const priority = priorityVersions.filter(
    (version, index, list): version is string =>
      !!version && list.indexOf(version) === index,
  );
  const entries: IFeaturedChangelogsByVersion = {};
  const legacy = state?.featuredChangelog;
  const legacyKey = getLegacyFeaturedChangelogKey(state);
  if (legacy && legacyKey && priority.includes(legacyKey)) {
    entries[legacyKey] = legacy;
  }
  Object.assign(entries, state?.featuredChangelogs, updates);

  const others = Object.keys(entries)
    .filter((version) => !priority.includes(version))
    .toSorted(compareVersionsDesc);
  const result: IFeaturedChangelogsByVersion = {};
  for (const version of [...priority, ...others]) {
    if (Object.keys(result).length >= MAX_FEATURED_CHANGELOG_VERSIONS) break;
    if (hasOwnVersion(entries, version)) {
      result[version] = entries[version] ?? null;
    }
  }
  return result;
}

/** Preserves installed cards before the update state clears or replaces its OTA target. */
export function migrateLegacyFeaturedChangelogBeforeBundleReset(
  state: IFeaturedChangelogState,
):
  | Pick<IFeaturedChangelogState, 'featuredChangelog' | 'featuredChangelogs'>
  | undefined {
  if (!state.jsBundleVersion || !state.featuredChangelog) return undefined;
  return {
    featuredChangelog: null,
    featuredChangelogs: buildFeaturedChangelogs(
      state,
      {},
      getFeaturedChangelogPriorityKeys(undefined),
    ),
  };
}

const VALID_MODE_VALUES = new Set<number>([
  ENotificationPushMessageMode.page,
  ENotificationPushMessageMode.dialog,
  ENotificationPushMessageMode.openInBrowser,
  ENotificationPushMessageMode.openInApp,
  ENotificationPushMessageMode.openInDapp,
  ENotificationPushMessageMode.command,
]);

// Modes whose `payload` is a URL the runtime dispatches to. These payloads
// must clear the same allowlist as `href`; the JSON-payload modes (page /
// dialog / command) parse their payload server-side and aren't URL targets.
const URL_PAYLOAD_MODES = new Set<number>([
  ENotificationPushMessageMode.openInBrowser,
  ENotificationPushMessageMode.openInApp,
  ENotificationPushMessageMode.openInDapp,
]);

function optionalTrimmedString(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined;
  const trimmed = value.trim();
  return trimmed.length > 0 && trimmed.length <= 4096 ? trimmed : undefined;
}

// Featured Changelog is a high-trust update surface: media is rendered
// directly and CTAs can open external content. Enforce HTTPS for media and
// for CTA URLs that open externally; allow OneKey deep links for in-app
// navigation. Exported so the dialog's runtime dispatch reuses the same list
// (defense in depth — no chance of the two lists drifting).
export const ALLOWED_FEATURED_HREF_PROTOCOLS = new Set([
  'https:',
  `${ONEKEY_APP_DEEP_LINK_NAME}:`,
  'onekey:',
]);

function isHttpsUrl(url: string | undefined): url is string {
  if (!url || !url.startsWith('https://')) return false;
  try {
    return new URL(url).protocol === 'https:';
  } catch {
    return false;
  }
}

export function isAllowedFeaturedHref(url: string | undefined): url is string {
  if (!url) return false;
  try {
    return ALLOWED_FEATURED_HREF_PROTOCOLS.has(new URL(url).protocol);
  } catch {
    return false;
  }
}

function normalizeFeaturedItem(raw: unknown): IFeaturedItem | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  // Record<string, unknown> is honest about untrusted input — every field is
  // validated below. Casting to Partial<IFeaturedItem> would imply present
  // fields already have the right type, which we cannot trust.
  const src = raw as Record<string, unknown>;

  const mediaUrl = optionalTrimmedString(src.mediaUrl);
  if (!mediaUrl || !isHttpsUrl(mediaUrl)) return undefined;

  const mediaType = src.mediaType;
  if (mediaType !== 'image' && mediaType !== 'video') return undefined;

  const rawHrefType = src.hrefType;
  const hrefType =
    rawHrefType === 'internal' || rawHrefType === 'external'
      ? rawHrefType
      : undefined;

  const rawMode = src.mode;
  const parsedMode =
    typeof rawMode === 'number' && VALID_MODE_VALUES.has(rawMode)
      ? (rawMode as ENotificationPushMessageMode)
      : undefined;
  const isUrlMode =
    parsedMode !== undefined && URL_PAYLOAD_MODES.has(parsedMode);

  const rawHref = optionalTrimmedString(src.href);
  const href = (
    hrefType === 'external' || isUrlMode
      ? isHttpsUrl(rawHref)
      : isAllowedFeaturedHref(rawHref)
  )
    ? rawHref
    : undefined;

  // For URL-class modes (openInBrowser / openInApp / openInDapp), the payload
  // IS an external/WebView URL target and must be strictly HTTPS. JSON-payload
  // modes (page/dialog/command) keep the trimmed payload as-is because
  // parseNotificationPayload JSON.parses it.
  const rawPayload = optionalTrimmedString(src.payload);
  const payload = isUrlMode && !isHttpsUrl(rawPayload) ? undefined : rawPayload;
  const mode = isUrlMode && !payload && !href ? undefined : parsedMode;

  return {
    title: optionalTrimmedString(src.title),
    description: optionalTrimmedString(src.description),
    mediaUrl,
    mediaType,
    ...(src.ctaAction === 'next'
      ? { ctaAction: 'next' as const }
      : {
          ctaText: optionalTrimmedString(src.ctaText),
          href,
          hrefType,
          mode,
          payload,
        }),
  };
}

export function normalizeFeaturedChangelog(
  raw: unknown,
  // The parent response's app version. When provided, the payload's own
  // `version` field must match exactly — featured content authored for a
  // different release would mislead users on the current update path and
  // could occupy a force-update blocker with the wrong copy.
  expectedVersion?: string,
): IFeaturedChangelog | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const src = raw as Record<string, unknown>;

  const version = optionalTrimmedString(src.version);
  if (!version || !Array.isArray(src.features)) return undefined;
  if (expectedVersion !== undefined && version !== expectedVersion) {
    return undefined;
  }

  const features = src.features
    .map((f) => normalizeFeaturedItem(f))
    .filter((f): f is IFeaturedItem => f !== undefined)
    .slice(0, 10);

  if (features.length === 0) return undefined;

  return {
    version,
    features,
  };
}
