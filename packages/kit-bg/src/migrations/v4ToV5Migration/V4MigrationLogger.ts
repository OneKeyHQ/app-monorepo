const diagnosticStages = [
  'eligibility',
  'password',
  'prepareMigration',
  'backup',
  'wallets',
  'prepareAccounts',
  'repairAccounts',
  'resumeMigration',
  'hardwareWallets',
  'hdWallets',
  'importedAccounts',
  'watchingAccounts',
  'customTokens',
  'addressBook',
  'discover',
  'history',
  'settings',
] as const;

type IV4MigrationDiagnosticStage = (typeof diagnosticStages)[number];

type IV4MigrationOperationCounts = {
  started: number;
  succeeded: number;
  failed: number;
};

export class V4MigrationLogger {
  private countsByStage = new Map<
    IV4MigrationDiagnosticStage,
    IV4MigrationOperationCounts
  >();

  getLogs() {
    // The export reaches the system clipboard and share sheet.
    return {
      stages: Object.fromEntries(
        diagnosticStages.flatMap((stage) => {
          const counts = this.countsByStage.get(stage);
          return counts ? [[stage, { ...counts }] as const] : [];
        }),
      ),
    };
  }

  clearLogs() {
    this.countsByStage.clear();
  }

  async runAsyncWithCatch<T>(
    fn: () => Promise<T>,
    {
      stage,
      errorResultFn = 'throwError',
    }: {
      stage: IV4MigrationDiagnosticStage;
      errorResultFn: (() => T) | 'throwError';
    },
  ): Promise<T> {
    let counts = this.countsByStage.get(stage);
    if (!counts) {
      counts = { started: 0, succeeded: 0, failed: 0 };
      this.countsByStage.set(stage, counts);
    }

    counts.started += 1;
    try {
      const result = await fn();
      counts.succeeded += 1;
      return result;
    } catch (error) {
      counts.failed += 1;
      if (errorResultFn === 'throwError') {
        throw error;
      }
      return errorResultFn();
    }
  }
}
