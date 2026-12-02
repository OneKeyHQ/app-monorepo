import {
  RELEASE_ENV_KEYS as SHARED_RELEASE_ENV_KEYS,
  getReleaseEnvSource as sharedGetReleaseEnvSource,
  getReleaseEnvValue as sharedGetReleaseEnvValue,
} from '../utils/releaseEnv.js';

export const RELEASE_ENV_KEYS = SHARED_RELEASE_ENV_KEYS;

export type ReleaseEnvKey = (typeof RELEASE_ENV_KEYS)[number];

export function getReleaseEnvValue(key: ReleaseEnvKey): string | undefined {
  return sharedGetReleaseEnvValue(key);
}

export function getReleaseEnvSource(): string {
  return sharedGetReleaseEnvSource();
}
