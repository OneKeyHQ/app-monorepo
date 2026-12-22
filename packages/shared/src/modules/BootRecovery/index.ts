// Desktop/Web: recovery is handled via desktopApi IPC, not native module
const BootRecovery = {
  isIOSLifecycleCoordinatorAvailable: (): boolean => false,
  isIOSInteractiveOperationAvailable: (): boolean => false,
  markBackgroundRuntimeReady: (
    _source?: string,
    _generation?: number | null,
  ): void => undefined,
  getRuntimeGeneration: async (
    _runtime?: 'main' | 'background',
  ): Promise<number | null> => null,
  reportMainUIReady: async (
    _source: string,
    _hasLayout: boolean,
    _generation: number | null | undefined,
    _sourceToken?: string,
  ): Promise<boolean> => false,
  revokeMainUIReady: async (
    _generation: number | null | undefined,
    _sourceToken: string,
  ): Promise<boolean> => false,
  beginInteractiveOperation: async (
    _generation: number | null | undefined,
    _source: string,
    _sourceToken: string,
    _operationToken: string,
    _maxDurationMs: number,
  ): Promise<boolean> => false,
  endInteractiveOperation: async (
    _generation: number | null | undefined,
    _operationToken: string,
  ): Promise<boolean> => false,
  preparePlannedRestart: async (
    _reason: string,
    _mode?: string,
  ): Promise<{
    usedCoordinator: boolean;
    confirmedFailureCount?: number;
    phase?: string;
    generation?: number;
  }> => ({ usedCoordinator: false }),
  markBootSuccess(): void {
    globalThis.desktopApi?.markBootSuccess?.();
  },
  setConsecutiveBootFailCount(count: number): void {
    globalThis.desktopApi?.setConsecutiveBootFailCount?.(count);
  },
  async getAndClearRecoveryAction(): Promise<string> {
    return '';
  },
};

export default BootRecovery;
