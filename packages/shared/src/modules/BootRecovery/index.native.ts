import { ReactNativeDeviceUtils } from '@onekeyfe/react-native-device-utils';
import { NativeModules, Platform } from 'react-native';

import platformEnv from '../../platformEnv';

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
  beginInteractiveOperation?(
    generation: number,
    source: string,
    sourceToken: string,
    operationToken: string,
    maxDurationMs: number,
  ): Promise<boolean>;
  endInteractiveOperation?(
    generation: number,
    operationToken: string,
  ): Promise<boolean>;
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
  if (Platform.OS !== 'ios') return undefined;
  const mod = (
    NativeModules as { OneKeyBootRecovery?: IOneKeyBootRecoveryNativeModule }
  )?.OneKeyBootRecovery;
  return mod && typeof mod.markMainUIReady === 'function' ? mod : undefined;
}

function isBackgroundRuntime(): boolean {
  return Boolean(platformEnv.isNativeBackgroundThread);
}

function getIOSMainBootRecoveryModule():
  | IOneKeyBootRecoveryNativeModule
  | undefined {
  return isBackgroundRuntime() ? undefined : getIOSBootRecoveryModule();
}

function isValidGeneration(
  generation: number | null | undefined,
): generation is number {
  return typeof generation === 'number' && generation > 0;
}

function trimNonEmpty(value?: string): string | undefined {
  const trimmed = value?.trim();
  return trimmed ? trimmed : undefined;
}

const mainRuntimeGenerationCache = new WeakMap<
  IOneKeyBootRecoveryNativeModule,
  Promise<number | null>
>();

async function fetchRuntimeGeneration(
  iosModule: IOneKeyBootRecoveryNativeModule,
  runtime?: 'main' | 'background',
): Promise<number | null> {
  if (runtime) {
    if (typeof iosModule.getRuntimeGenerationForRuntime === 'function') {
      const generation =
        await iosModule.getRuntimeGenerationForRuntime(runtime);
      return isValidGeneration(generation) ? generation : null;
    }
    if (runtime === 'background') return null;
  }
  if (typeof iosModule.getRuntimeGeneration !== 'function') return null;
  const generation = await iosModule.getRuntimeGeneration();
  return isValidGeneration(generation) ? generation : null;
}

const BootRecovery = {
  isIOSLifecycleCoordinatorAvailable(): boolean {
    return Boolean(getIOSBootRecoveryModule());
  },

  isIOSInteractiveOperationAvailable(): boolean {
    const iosModule = getIOSMainBootRecoveryModule();
    return Boolean(
      typeof iosModule?.beginInteractiveOperation === 'function' &&
      typeof iosModule?.endInteractiveOperation === 'function',
    );
  },

  markBackgroundRuntimeReady(source = 'js', generation?: number | null): void {
    const iosModule = getIOSBootRecoveryModule();
    if (!iosModule) return;
    if (typeof iosModule.markRuntimeReadyWithGeneration === 'function') {
      if (isValidGeneration(generation)) {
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
    if (!iosModule) return null;
    if (!isBackgroundRuntime() && (runtime === 'main' || !runtime)) {
      const cached = mainRuntimeGenerationCache.get(iosModule);
      if (cached) return cached;
      const promise = fetchRuntimeGeneration(iosModule, 'main')
        .catch(() => null)
        .then((generation) => {
          if (!isValidGeneration(generation)) {
            if (mainRuntimeGenerationCache.get(iosModule) === promise) {
              mainRuntimeGenerationCache.delete(iosModule);
            }
            return null;
          }
          return generation;
        });
      mainRuntimeGenerationCache.set(iosModule, promise);
      return promise;
    }
    return fetchRuntimeGeneration(iosModule, runtime);
  },

  async reportMainUIReady(
    source: string,
    hasLayout: boolean,
    generation: number | null | undefined,
    sourceToken?: string,
  ): Promise<boolean> {
    const iosModule = getIOSMainBootRecoveryModule();
    if (
      !iosModule?.markMainUIReady ||
      !hasLayout ||
      !isValidGeneration(generation)
    ) {
      return false;
    }
    const normalizedToken = trimNonEmpty(sourceToken);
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
        // Native holds each wait until the next valid challenge or null.
        void (async () => {
          while (true) {
            const challenge = await iosModule.waitForMainUIStabilityProbe?.(
              generation,
              normalizedToken,
            );
            if (typeof challenge !== 'string' || challenge.length === 0) {
              return;
            }
            if (
              await iosModule.ackMainUIStabilityProbe?.(
                generation,
                normalizedToken,
                challenge,
              )
            ) {
              return;
            }
          }
        })().catch(() => undefined);
      }
      return accepted;
    }
    return iosModule.markMainUIReady(generation, source, true);
  },

  async revokeMainUIReady(
    generation: number | null | undefined,
    sourceToken: string,
  ): Promise<boolean> {
    const iosModule = getIOSMainBootRecoveryModule();
    const token = trimNonEmpty(sourceToken);
    if (
      !iosModule?.revokeMainUIReady ||
      !isValidGeneration(generation) ||
      !token
    ) {
      return false;
    }
    return iosModule.revokeMainUIReady(generation, token);
  },

  async beginInteractiveOperation(
    generation: number | null | undefined,
    source: string,
    sourceToken: string,
    operationToken: string,
    maxDurationMs: number,
  ): Promise<boolean> {
    const iosModule = getIOSMainBootRecoveryModule();
    const normSource = trimNonEmpty(source);
    const normSourceToken = trimNonEmpty(sourceToken);
    const normOpToken = trimNonEmpty(operationToken);
    if (
      !iosModule?.beginInteractiveOperation ||
      !isValidGeneration(generation) ||
      !normSource ||
      !normSourceToken ||
      !normOpToken ||
      !Number.isFinite(maxDurationMs) ||
      maxDurationMs <= 0
    ) {
      return false;
    }
    return iosModule.beginInteractiveOperation(
      generation,
      normSource,
      normSourceToken,
      normOpToken,
      maxDurationMs,
    );
  },

  async endInteractiveOperation(
    generation: number | null | undefined,
    operationToken: string,
  ): Promise<boolean> {
    const iosModule = getIOSMainBootRecoveryModule();
    const opToken = trimNonEmpty(operationToken);
    if (
      !iosModule?.endInteractiveOperation ||
      !isValidGeneration(generation) ||
      !opToken
    ) {
      return false;
    }
    return iosModule.endInteractiveOperation(generation, opToken);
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
    if (!iosModule?.preparePlannedRestart) return { usedCoordinator: false };
    const normalizedMode = trimNonEmpty(mode);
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
      if (isBackgroundRuntime()) return;
      void BootRecovery.getRuntimeGeneration('main')
        .then((generation) =>
          isValidGeneration(generation)
            ? iosModule.markMainUIReady?.(
                generation,
                'legacy_markBootSuccess',
                true,
              )
            : false,
        )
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
