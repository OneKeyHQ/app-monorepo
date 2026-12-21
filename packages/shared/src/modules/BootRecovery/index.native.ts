import { ReactNativeDeviceUtils } from '@onekeyfe/react-native-device-utils';
import { NativeModules, Platform } from 'react-native';

interface IOneKeyBootRecoveryNativeModule {
  markBackgroundRuntimeReady?(source: string): void;
  markRuntimeReadyWithGeneration?(generation: number, source: string): void;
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
  waitForMainUIStabilityProbe?(
    generation: number,
    sourceToken: string,
  ): Promise<string | null>;
  ackMainUIStabilityProbe?(
    generation: number,
    sourceToken: string,
    challenge: string,
  ): Promise<boolean>;
  getRuntimeGeneration?(): Promise<number>;
  getRuntimeGenerationForRuntime?(runtime: string): Promise<number>;
  preparePlannedRestart?(reason: string): Promise<{
    generation: number;
    confirmedFailureCount: number;
    phase: string;
  }>;
  preparePlannedRestartWithMode?(
    reason: string,
    mode: string,
  ): Promise<{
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

  markBackgroundRuntimeReady(source = 'js', generation?: number | null): void {
    const iosModule = getIOSBootRecoveryModule();
    if (!iosModule) {
      return;
    }
    if (typeof iosModule.markRuntimeReadyWithGeneration === 'function') {
      if (typeof generation === 'number' && generation > 0) {
        iosModule.markRuntimeReadyWithGeneration(generation, source);
      }
      return;
    }
    iosModule.markBackgroundRuntimeReady?.(source);
  },

  async getRuntimeGeneration(
    runtime?: 'main' | 'background',
  ): Promise<number | null> {
    const iosModule = getIOSBootRecoveryModule();
    if (!iosModule) {
      return null;
    }
    if (runtime) {
      if (typeof iosModule.getRuntimeGenerationForRuntime === 'function') {
        const generation =
          await iosModule.getRuntimeGenerationForRuntime(runtime);
        return typeof generation === 'number' && generation > 0
          ? generation
          : null;
      }
      if (runtime === 'background') {
        return null;
      }
    }
    if (!iosModule.getRuntimeGeneration) {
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
      const accepted = await iosModule.markMainUIReadyWithToken(
        generation,
        source,
        true,
        normalizedToken,
      );
      if (
        accepted &&
        typeof iosModule.waitForMainUIStabilityProbe === 'function' &&
        typeof iosModule.ackMainUIStabilityProbe === 'function'
      ) {
        const runStabilityProbeLoop = async () => {
          // Each wait is held native-side until the next fresh valid challenge
          // or null (revoked/generation-changed/terminal), with no polling.
          while (true) {
            const challenge = await iosModule.waitForMainUIStabilityProbe?.(
              generation,
              normalizedToken,
            );
            if (typeof challenge !== 'string' || challenge.length === 0) {
              return;
            }
            const acknowledged = await iosModule.ackMainUIStabilityProbe?.(
              generation,
              normalizedToken,
              challenge,
            );
            if (acknowledged) {
              return;
            }
          }
        };
        void runStabilityProbeLoop().catch(() => undefined);
      }
      return accepted;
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

  async preparePlannedRestart(
    reason: string,
    mode?: string,
  ): Promise<{
    usedCoordinator: boolean;
    confirmedFailureCount?: number;
    phase?: string;
    generation?: number;
  }> {
    const iosModule = getIOSBootRecoveryModule();
    if (!iosModule?.preparePlannedRestart) {
      return { usedCoordinator: false };
    }
    const normalizedMode = mode?.trim();
    const result =
      normalizedMode &&
      typeof iosModule.preparePlannedRestartWithMode === 'function'
        ? await iosModule.preparePlannedRestartWithMode(reason, normalizedMode)
        : await iosModule.preparePlannedRestart(reason);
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
