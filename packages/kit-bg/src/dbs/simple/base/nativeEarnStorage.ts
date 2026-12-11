import type { ISimpleDbStorage } from './SimpleDbEntityBase';

export function getNativeEarnStorage(): ISimpleDbStorage | undefined {
  return undefined;
}

export async function resetNativeEarnStorageForAppReset() {}
