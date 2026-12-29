// --- Types ---

export interface IMinimumReleaseAgeConfig {
  days: number;
  allowlist: string[];
  blockOnFailure: boolean;
  registryUrl: string;
}

export interface IPackageRef {
  name: string;
  version: string;
}

export type ICheckStatus = 'ok' | 'too_young' | 'skipped' | 'error';

export interface ICheckResult {
  status: ICheckStatus;
  ageDays?: number;
  error?: string;
}

export interface INpmPackageMeta {
  time?: Record<string, string>;
}

export interface ICheckDeps {
  now: Date;
  fetchMeta: (name: string, registryUrl: string) => Promise<INpmPackageMeta>;
}

// --- Default config ---

const DEFAULT_CONFIG: IMinimumReleaseAgeConfig = {
  days: 7,
  allowlist: [],
  blockOnFailure: true,
  registryUrl: 'https://registry.npmjs.org',
};

// --- Functions ---

export function parseConfig(
  pkg: Record<string, unknown>,
): IMinimumReleaseAgeConfig {
  const raw = pkg.minimumReleaseAge;
  if (!raw || typeof raw !== 'object') {
    return { ...DEFAULT_CONFIG };
  }
  const cfg = raw as Record<string, unknown>;
  return {
    days: typeof cfg.days === 'number' ? cfg.days : DEFAULT_CONFIG.days,
    allowlist: Array.isArray(cfg.allowlist)
      ? (cfg.allowlist as string[])
      : DEFAULT_CONFIG.allowlist,
    blockOnFailure:
      typeof cfg.blockOnFailure === 'boolean'
        ? cfg.blockOnFailure
        : DEFAULT_CONFIG.blockOnFailure,
    registryUrl:
      typeof cfg.registryUrl === 'string'
        ? cfg.registryUrl
        : DEFAULT_CONFIG.registryUrl,
  };
}

function globToRegExp(pattern: string): RegExp {
  const escaped = pattern
    .replace(/[.+^${}()|[\]\\]/g, '\\$&')
    .replace(/\*/g, '.*');
  return new RegExp(`^${escaped}$`);
}

export function matchesAllowlist(
  name: string,
  allowlist: string[],
  version?: string,
): boolean {
  if (allowlist.length === 0) {
    return false;
  }
  return allowlist.some((pattern) => {
    // Support exact version-pinned allowlist entries such as `cross-spawn@7.1.0`
    // or `@scope/pkg@1.2.3` so emergency CVE fixes do not disable release-age
    // verification for future versions of the package.
    const versionSeparator = pattern.indexOf('@', 1);
    if (versionSeparator !== -1) {
      if (version === undefined) {
        return false;
      }
      const patternName = pattern.slice(0, versionSeparator);
      const patternVersion = pattern.slice(versionSeparator + 1);
      return patternName === name && patternVersion === version;
    }
    return globToRegExp(pattern).test(name);
  });
}

export async function checkPackageAge(
  ref: IPackageRef,
  config: IMinimumReleaseAgeConfig,
  deps: ICheckDeps,
): Promise<ICheckResult> {
  if (matchesAllowlist(ref.name, config.allowlist, ref.version)) {
    return { status: 'skipped' };
  }

  try {
    const meta = await deps.fetchMeta(ref.name, config.registryUrl);

    if (!meta.time) {
      return {
        status: 'error',
        error: `No publish-time metadata found for ${ref.name}`,
      };
    }

    const publishTimeStr = meta.time[ref.version];
    if (!publishTimeStr) {
      return {
        status: 'error',
        error: `No publish time found for ${ref.name}@${ref.version}`,
      };
    }

    const publishDate = new Date(publishTimeStr);
    const ageMs = deps.now.getTime() - publishDate.getTime();
    const ageDays = Math.floor(ageMs / (1000 * 60 * 60 * 24));

    if (ageDays < config.days) {
      return { status: 'too_young', ageDays };
    }

    return { status: 'ok', ageDays };
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    return { status: 'error', error: message };
  }
}
