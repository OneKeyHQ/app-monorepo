import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

interface IExtractedWarning {
  kind: string;
  title: string;
  detail: string;
}

interface IExtractedAction {
  role: string;
  resume: string | null;
  sites: Array<{
    file: string;
    line: number;
    forwarding?: boolean;
    effects: Array<{ kind: string; call: string }>;
  }>;
  warnings: IExtractedWarning[];
  portals: Array<{ entry: string; via: string }>;
  rulesUsed: string[];
}

interface IExtractedHostMap {
  policyName: string;
  scannedFiles: number;
  actions: Record<string, IExtractedAction>;
  rules: Record<string, Array<{ file: string; line: number; kind: string }>>;
  entries: Record<
    string,
    Array<{ file: string; line: number; callee: string }>
  >;
}

const scriptPath = resolve(__dirname, 'formal/extract-host-map.mjs');

function runExtractor(
  policy: 'UpdatePolicy' | 'StartupPolicy',
): IExtractedHostMap {
  const stdout = execFileSync(
    process.execPath,
    [scriptPath, '--policy', policy],
    {
      encoding: 'utf8',
    },
  );
  return JSON.parse(stdout) as IExtractedHostMap;
}

describe('extract-host-map deterministic AST scanner', () => {
  it('maps UpdatePolicy actions, rules, entrypoints, and implicit side-effect warnings', () => {
    const hostMap = runExtractor('UpdatePolicy');

    expect(hostMap.policyName).toBe('UpdatePolicy');
    expect(hostMap.scannedFiles).toBeGreaterThanOrEqual(30);

    const required = readFileSync(
      resolve(__dirname, 'formal/required-entries.txt'),
      'utf8',
    )
      .trim()
      .split(/\s+/);
    expect(
      required.filter((key) => !hostMap.entries[key.replace('.', ':')]?.length),
    ).toEqual([]);
    for (const event of ['Startup', 'Unlocked']) {
      expect(hostMap.entries[`AwaitUnlock:${event}`]).toContainEqual(
        expect.objectContaining({
          file: expect.stringMatching(/AppUpdateForeground\.tsx$/),
        }),
      );
    }
    expect(hostMap.entries['Store:Cancel']).toEqual(
      hostMap.entries['Offer:Cancel'],
    );

    // Core stateful entrypoints and rules are mapped to concrete TS locations.
    expect(hostMap.entries['Assess:Check']?.length).toBeGreaterThanOrEqual(1);
    expect(hostMap.entries['Assess:Transfer']?.length).toBeGreaterThanOrEqual(
      1,
    );
    expect(hostMap.entries['Ready:InstallNow']?.length).toBeGreaterThanOrEqual(
      1,
    );
    expect(hostMap.rules.HeaderSurface?.length).toBeGreaterThanOrEqual(1);
    expect(hostMap.rules.VerifyReceipt?.length).toBeGreaterThanOrEqual(1);
    expect(hostMap.rules.PreviewAction?.length).toBeGreaterThanOrEqual(2);

    // Detects hidden UI prompt inside read-prefixed action ReadArtifact.
    expect(
      hostMap.actions.ReadArtifact?.warnings.some(
        (w) => w.kind === 'read_side_effect',
      ),
    ).toBe(true);

    // Detects nested state-machine handoffs (portals) inside PrepareTarget and ReconcileLaunch.
    expect(
      hostMap.actions.PrepareTarget?.portals.some(
        (p) => p.entry === 'Ready:DispatchReady',
      ),
    ).toBe(true);
    expect(
      hostMap.actions.ReconcileLaunch?.portals.some(
        (p) => p.entry === 'Pending:Startup',
      ),
    ).toBe(true);

    // Detects implicit UI dialogs inside non-view actions DisableDiff and RecordFailure.
    expect(
      hostMap.actions.DisableDiff?.warnings.some(
        (w) => w.kind === 'implicit_ui',
      ),
    ).toBe(true);
    expect(
      hostMap.actions.RecordFailure?.warnings.some(
        (w) => w.kind === 'implicit_ui',
      ),
    ).toBe(true);

    // Detects polymorphic host implementations for Retire across distinct service sites.
    expect(
      hostMap.actions.Retire?.warnings.some((w) => w.kind === 'polymorphic'),
    ).toBe(true);
  });

  it('maps StartupPolicy synchronous rules to their host call sites', () => {
    const startupMap = runExtractor('StartupPolicy');

    expect(startupMap.policyName).toBe('StartupPolicy');
    expect(startupMap.rules.Entry?.length).toBeGreaterThanOrEqual(1);
    expect(startupMap.rules.Splash?.length).toBeGreaterThanOrEqual(1);
    expect(startupMap.rules.LaunchEvents?.length).toBeGreaterThanOrEqual(1);
  });
});
