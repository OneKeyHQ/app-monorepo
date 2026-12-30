import { createUSDaiFundingPlan } from './planner';
import {
  buildUSDaiProgressSteps,
  buildUSDaiSwapRouteNodes,
  deriveUSDaiFeeSummary,
  formatUSDaiSwapProviderLabel,
  getUSDaiProgress,
  isLifiSwapQuote,
  isUSDaiRouteCProjectionDeterminate,
  usdAiGroup,
  usdAiScope,
} from './usdAiFundingStore';

const ACCOUNT = 'hd-1--m/44/60/0/0/0';
const ADDRESS = '0x034d28a39c5c48aaca4d87e7775fe202f6cbfc6b';
const ARBITRUM = 'evm--42161';
const VAULT = '0x0b2b2b2076d95dda7817e785989fe353fe955ef9';

describe('usdAiFundingStore', () => {
  it('recognizes LI.FI provider identifiers and rejects non-LI.FI quotes', () => {
    expect(isLifiSwapQuote({ info: { provider: 'SwapLifi' } })).toBe(true);
    expect(
      isLifiSwapQuote({ info: { provider: 'lifi', providerName: 'Li.fi' } }),
    ).toBe(true);
    expect(isLifiSwapQuote({ info: { provider: '1inch' } })).toBe(false);
    expect(
      formatUSDaiSwapProviderLabel({ info: { provider: 'SwapLifi' } }),
    ).toBe('LI.FI');
    expect(
      formatUSDaiSwapProviderLabel({
        info: { provider: '1inch', providerName: '1inch' },
      }),
    ).toBe('1inch');
  });

  it('builds 2-node Route A and 4-node Route C EarnSwapRoute graphs', () => {
    const routeANodes = buildUSDaiSwapRouteNodes({
      route: 'route_a_direct_susdai',
      swapProviderLabel: 'LI.FI',
    });
    expect(routeANodes.map((n) => n.token.symbol)).toEqual(['USDC', 'sUSDai']);
    expect(routeANodes[0].connector?.text?.text).toBe('LI.FI');

    const routeCNodes = buildUSDaiSwapRouteNodes({
      route: 'route_c_pyusd_mint',
      swapProviderLabel: 'LI.FI',
    });
    expect(routeCNodes.map((n) => n.token.symbol)).toEqual([
      'USDC',
      'PYUSD',
      'USDai',
      'sUSDai',
    ]);
    expect(routeCNodes.map((n) => n.connector?.text?.text)).toEqual([
      'LI.FI',
      'Mint',
      'Deposit',
      undefined,
    ]);
  });

  it('maps Route C dynamic 3, 4 and 5-step progress states from live funding record and allowance preview', () => {
    const labels = {
      approve: 'Approve',
      approveSwap: 'Approve and Swap',
      swap: 'Swap',
      mint: 'Mint',
      deposit: 'Deposit',
    };

    // Unapproved preview -> 5 steps
    expect(
      buildUSDaiProgressSteps({
        route: 'route_c_pyusd_mint',
        isRunning: false,
        approvals: { pyusd: 'required', usdAi: 'required' },
        labels,
      }).map((s) => [s.id, s.label, s.status]),
    ).toEqual([
      ['swap', '1. Swap', 'current'],
      ['approve_pyusd', '2. Approve', 'waiting'],
      ['mint_usdai', '3. Mint', 'waiting'],
      ['approve_usdai', '4. Approve', 'waiting'],
      ['stake', '5. Deposit', 'waiting'],
    ]);

    // PYUSD approved, USDai needs approval -> 4 steps
    expect(
      buildUSDaiProgressSteps({
        route: 'route_c_pyusd_mint',
        isRunning: false,
        approvals: { pyusd: 'satisfied', usdAi: 'required' },
        labels,
      }).map((s) => s.label),
    ).toEqual(['1. Swap', '2. Mint', '3. Approve', '4. Deposit']);

    // Both PYUSD and USDai approved -> 3 steps
    expect(
      buildUSDaiProgressSteps({
        route: 'route_c_pyusd_mint',
        isRunning: false,
        approvals: { pyusd: 'satisfied', usdAi: 'satisfied' },
        labels,
      }).map((s) => s.label),
    ).toEqual(['1. Swap', '2. Mint', '3. Deposit']);

    // Live run where PYUSD approval was skipped and mint is pending, USD.AI approval still required
    const record = createUSDaiFundingPlan({
      id: 'run-1',
      route: 'route_c_pyusd_mint',
      accountId: ACCOUNT,
      accountAddress: ADDRESS,
      networkId: ARBITRUM,
      vault: VAULT,
      amount: '100',
    });
    record.steps[0].status = 'confirmed';
    record.steps[1].status = 'skipped';
    record.steps[2].status = 'pending';

    const steps = buildUSDaiProgressSteps({
      route: 'route_c_pyusd_mint',
      record,
      isRunning: true,
      approvals: { pyusd: 'required', usdAi: 'required' },
      labels,
    });
    expect(steps.map((s) => [s.label, s.status, s.isRunning])).toEqual([
      ['1. Swap', 'completed', false],
      ['2. Mint', 'current', true],
      ['3. Approve', 'waiting', false],
      ['4. Deposit', 'waiting', false],
    ]);
  });

  it('maps Route A as a single combined operation with or without swap approval', () => {
    const labels = {
      approve: 'Approve',
      approveSwap: 'Approve and Swap',
      swap: 'Swap',
      mint: 'Mint',
      deposit: 'Deposit',
    };
    expect(
      buildUSDaiProgressSteps({
        route: 'route_a_direct_susdai',
        isRunning: false,
        needsSwapApproval: false,
        labels,
      }).map((s) => s.label),
    ).toEqual(['1. Swap']);

    expect(
      buildUSDaiProgressSteps({
        route: 'route_a_direct_susdai',
        isRunning: false,
        needsSwapApproval: true,
        labels,
      }).map((s) => s.label),
    ).toEqual(['1. Approve and Swap']);
  });

  it('restores only the verified receipt in the same wallet, vault and network', () => {
    const identity = {
      accountId: ACCOUNT,
      networkId: ARBITRUM,
      accountAddress: ADDRESS,
      vault: VAULT,
    };
    const record = createUSDaiFundingPlan({
      ...identity,
      id: 'run',
      route: 'route_c_pyusd_mint',
      amount: '100',
    });
    const scope = usdAiScope(record, 'swap');
    const swap = {
      scope,
      funding: {
        status: 'funded',
        txId: 'swap1',
        receivedAmount: '93',
        intentAmount: '100',
      },
    } as const;
    expect(usdAiGroup(identity)).toBe(
      usdAiGroup({ ...identity, accountAddress: ADDRESS.toUpperCase() }),
    );
    expect(getUSDaiProgress(identity, []).kind).toBe('new');
    expect(
      getUSDaiProgress({ ...identity, accountId: 'other' }, [swap]).kind,
    ).toBe('blocked');
    expect(
      getUSDaiProgress(identity, [{ scope, funding: { status: 'unknown' } }])
        .kind,
    ).toBe('recheck');
    expect(getUSDaiProgress(identity, [swap])).toMatchObject({
      kind: 'resume',
      amount: '93',
    });
    const mint = {
      scope: usdAiScope(record, 'mint_usdai'),
      funding: {
        status: 'submitted',
        txId: 'mint1',
        source: { scope, txId: 'swap1' },
      },
    } as const;
    expect(getUSDaiProgress(identity, [mint, swap])).toMatchObject({
      kind: 'recheck',
      step: 'mint_usdai',
    });
    expect(getUSDaiProgress(identity, [mint]).kind).toBe('blocked');
    expect(
      getUSDaiProgress(identity, [
        {
          scope: mint.scope,
          funding: { status: 'funded', txId: 'mint1', receivedAmount: '92' },
        },
      ]),
    ).toMatchObject({
      kind: 'resume',
      amount: '92',
      record: {
        steps: [
          { status: 'confirmed' },
          { status: 'confirmed' },
          { status: 'confirmed' },
          { status: 'idle' },
          { status: 'idle' },
        ],
      },
    });
  });
  it('does not treat a partial match or a misleading display label as LI.FI', () => {
    expect(
      isLifiSwapQuote({ info: { provider: 'notlifi', providerName: 'LI.FI' } }),
    ).toBe(false);
  });

  it('synchronizes deriveUSDaiFeeSummary with buildUSDaiProgressSteps across new, resume and recheck stages', () => {
    const identity = {
      accountId: ACCOUNT,
      networkId: ARBITRUM,
      accountAddress: ADDRESS,
      vault: VAULT,
    };
    const plan = createUSDaiFundingPlan({
      ...identity,
      id: 'fee-sync',
      route: 'route_c_pyusd_mint',
      amount: '10',
    });
    // Fresh Route C with satisfied approvals: no continuation approval
    expect(
      deriveUSDaiFeeSummary({
        route: 'route_c_pyusd_mint',
        approvals: { pyusd: 'satisfied', usdAi: 'satisfied' },
      }),
    ).toEqual({
      needsContinuationApproval: false,
      resumeFrom: undefined,
    });

    // Recheck on USD.AI approval (pending): Swap & Mint done -> resumeFrom 'USDai', needsContinuationApproval true
    const mintScope = usdAiScope(plan, 'mint_usdai');
    const approveRecheck = getUSDaiProgress(identity, [
      {
        scope: mintScope,
        funding: { status: 'funded', txId: 'm1', receivedAmount: '9.98' },
      },
      {
        scope: usdAiScope(plan, 'approve_usdai'),
        funding: {
          status: 'submitted',
          txId: 'a1',
          intentAmount: '9.98',
          source: { scope: mintScope, txId: 'm1' },
        },
      },
    ]);
    expect(approveRecheck).toMatchObject({
      kind: 'recheck',
      workingAmount: '9.98',
    });
    expect(
      deriveUSDaiFeeSummary({
        route: 'route_c_pyusd_mint',
        record: 'record' in approveRecheck ? approveRecheck.record : undefined,
        approvals: { pyusd: 'satisfied', usdAi: 'satisfied' },
      }),
    ).toEqual({
      needsContinuationApproval: true,
      resumeFrom: 'USDai',
    });

    // Unconfirmed ('unknown') allowances remain indeterminate until either RPC or live step execution resolves them
    expect(
      isUSDaiRouteCProjectionDeterminate({
        route: 'route_c_pyusd_mint',
        approvals: { pyusd: 'unknown', usdAi: 'satisfied' },
      }),
    ).toBe(false);
    expect(
      deriveUSDaiFeeSummary({
        route: 'route_c_pyusd_mint',
        approvals: { pyusd: 'unknown', usdAi: 'unknown' },
      }),
    ).toEqual({
      needsContinuationApproval: false,
      resumeFrom: undefined,
    });

    // Once live execution skips PYUSD approval and starts USD.AI approval, projection becomes determinate even with 'unknown' preview
    const liveRun = createUSDaiFundingPlan({
      ...identity,
      id: 'live-run',
      route: 'route_c_pyusd_mint',
      amount: '10',
    });
    liveRun.steps[0].status = 'confirmed';
    liveRun.steps[1].status = 'skipped';
    liveRun.steps[2].status = 'confirmed';
    liveRun.steps[3].status = 'signing';
    expect(
      isUSDaiRouteCProjectionDeterminate({
        route: 'route_c_pyusd_mint',
        record: liveRun,
        approvals: { pyusd: 'unknown', usdAi: 'unknown' },
      }),
    ).toBe(true);
  });
});
