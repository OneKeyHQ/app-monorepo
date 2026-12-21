import { ReactNativeDeviceUtils } from '@onekeyfe/react-native-device-utils';
import { NativeModules, Platform } from 'react-native';

interface IOneKeyBootRecoveryNativeModule {
  markBackgroundRuntimeReady?(source: string): void;
  markMainUIReady?(
    generation: number,
    source: string,
    hasLayout: boolean,
  ): Promise<boolean>;
  markMainUIReadyWithToken?(
    generation: number,
    source: string,
    hasLayout: boolean,
    sourceToken: string,
  ): Promise<boolean>;
  revokeMainUIReady?(generation: number, sourceToken: string): Promise<boolean>;
  getRuntimeGeneration?(): Promise<number>;
  preparePlannedRestart?(reason: string): Promise<{
    generation: number;
    confirmedFailureCount: number;
    phase: string;
  }>;
  requestForcedRecovery?(source: string): Promise<boolean>;
}

function getIOSBootRecoveryModule():
  | IOneKeyBootRecoveryNativeModule
  | undefined {
  if (Platform.OS !== 'ios') {
    return undefined;
  }
  const mod = (
    NativeModules as {
      OneKeyBootRecovery?: IOneKeyBootRecoveryNativeModule;
    }
  )?.OneKeyBootRecovery;
  if (!mod || typeof mod.markMainUIReady !== 'function') {
    return undefined;
  }
  return mod;
}

function isBackgroundRuntime(): boolean {
  return (
    (
      globalThis as typeof globalThis & {
        __ONEKEY_RUNTIME_KIND__?: 'main' | 'background';
      }
    ).__ONEKEY_RUNTIME_KIND__ === 'background'
  );
}

const BootRecovery = {
  isIOSLifecycleCoordinatorAvailable(): boolean {
    return Boolean(getIOSBootRecoveryModule());
  },

  markBackgroundRuntimeReady(source = 'js'): void {
    const iosModule = getIOSBootRecoveryModule();
    iosModule?.markBackgroundRuntimeReady?.(source);
  },

  async getRuntimeGeneration(): Promise<number | null> {
    const iosModule = getIOSBootRecoveryModule();
    if (!iosModule?.getRuntimeGeneration) {
      return null;
    }
    const generation = await iosModule.getRuntimeGeneration();
    return typeof generation === 'number' && generation > 0 ? generation : null;
  },

  async reportMainUIReady(
    source: string,
    hasLayout: boolean,
    generation: number | null | undefined,
    sourceToken?: string,
  ): Promise<boolean> {
    const iosModule = getIOSBootRecoveryModule();
    if (
      !iosModule?.markMainUIReady ||
      isBackgroundRuntime() ||
      !hasLayout ||
      typeof generation !== 'number' ||
      generation <= 0
    ) {
      return false;
    }
    const normalizedToken = sourceToken?.trim();
    if (
      normalizedToken &&
      typeof iosModule.markMainUIReadyWithToken === 'function'
    ) {
      return iosModule.markMainUIReadyWithToken(
        generation,
        source,
        true,
        normalizedToken,
      );
    }
    return iosModule.markMainUIReady(generation, source, true);
  },

  async revokeMainUIReady(
    generation: number | null | undefined,
    sourceToken: string,
  ): Promise<boolean> {
    const iosModule = getIOSBootRecoveryModule();
    const normalizedToken = sourceToken.trim();
    if (
      !iosModule?.revokeMainUIReady ||
      isBackgroundRuntime() ||
      typeof generation !== 'number' ||
      generation <= 0 ||
      !normalizedToken
    ) {
      return false;
    }
    return iosModule.revokeMainUIReady(generation, normalizedToken);
  },

  async preparePlannedRestart(reason: string): Promise<{
    usedCoordinator: boolean;
    confirmedFailureCount?: number;
    phase?: string;
    generation?: number;
  }> {
    const iosModule = getIOSBootRecoveryModule();
    if (!iosModule?.preparePlannedRestart) {
      return { usedCoordinator: false };
    }
    const result = await iosModule.preparePlannedRestart(reason);
    return {
      usedCoordinator: true,
      confirmedFailureCount: result?.confirmedFailureCount,
      phase: result?.phase,
      generation: result?.generation,
    };
  },

  markBootSuccess(): void {
    const iosModule = getIOSBootRecoveryModule();
    if (iosModule?.markMainUIReady) {
      // On new iOS native, never let background runtime clear foreground state.
      if (isBackgroundRuntime() || !iosModule.getRuntimeGeneration) {
        return;
      }
      void iosModule
        .getRuntimeGeneration()
        .then((generation) => {
          if (typeof generation === 'number' && generation > 0) {
            return iosModule.markMainUIReady?.(
              generation,
              'legacy_markBootSuccess',
              true,
            );
          }
          return false;
        })
        .catch(() => undefined);
      return;
    }
    ReactNativeDeviceUtils.markBootSuccess();
  },

  setConsecutiveBootFailCount(count: number): void {
    const iosModule = getIOSBootRecoveryModule();
    if (iosModule?.requestForcedRecovery && count >= 3) {
      void iosModule.requestForcedRecovery('dev_settings').catch(() => {
        // Fallback to legacy counter write if native bridge rejects
        try {
          ReactNativeDeviceUtils.setConsecutiveBootFailCount(count);
        } catch {
          // Best effort
        }
      });
      return;
    }
    ReactNativeDeviceUtils.setConsecutiveBootFailCount(count);
  },

  async getAndClearRecoveryAction(): Promise<string> {
    return ReactNativeDeviceUtils.getAndClearRecoveryAction();
  },
};

export default BootRecovery;
