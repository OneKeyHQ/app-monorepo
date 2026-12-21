// Desktop/Web: recovery is handled via desktopApi IPC, not native module
const BootRecovery = {
  isIOSLifecycleCoordinatorAvailable(): boolean {
    return false;
  },
  markBackgroundRuntimeReady(
    _source?: string,
    _generation?: number | null,
  ): void {
    // iOS native coordinator only
  },
  async getRuntimeGeneration(
    _runtime?: 'main' | 'background',
  ): Promise<number | null> {
    return null;
  },
  async reportMainUIReady(
    _source: string,
    _hasLayout: boolean,
    _generation: number | null | undefined,
    _sourceToken?: string,
  ): Promise<boolean> {
    return false;
  },
  async revokeMainUIReady(
    _generation: number | null | undefined,
    _sourceToken: string,
  ): Promise<boolean> {
    return false;
  },
  async preparePlannedRestart(
    _reason: string,
    _mode?: string,
  ): Promise<{
    usedCoordinator: boolean;
    confirmedFailureCount?: number;
    phase?: string;
    generation?: number;
  }> {
    return { usedCoordinator: false };
  },
  markBootSuccess(): void {
    globalThis.desktopApi?.markBootSuccess?.();
  },
  setConsecutiveBootFailCount(count: number): void {
    globalThis.desktopApi?.setConsecutiveBootFailCount?.(count);
  },
  async getAndClearRecoveryAction(): Promise<string> {
    // Desktop reports Sentry directly from main process, no JS-layer flag needed
    return '';
  },
};

export default BootRecovery;
