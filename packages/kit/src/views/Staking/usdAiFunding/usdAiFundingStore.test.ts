import { createUSDaiFundingPlan } from './planner';
import {
  buildUSDaiProgressSteps,
  buildUSDaiSwapRouteNodes,
  clearUSDaiFundingRecord,
  formatUSDaiSwapProviderLabel,
  getUSDaiFundingRecord,
  isLifiSwapQuote,
  saveUSDaiFundingRecord,
} from './usdAiFundingStore';

const ACCOUNT = 'hd-1--m/44/60/0/0/0';
const ADDRESS = '0x034d28a39c5c48aaca4d87e7775fe202f6cbfc6b';
const ARBITRUM = 'evm--42161';
const VAULT = '0x0b2b2b2076d95dda7817e785989fe353fe955ef9';

describe('usdAiFundingStore', () => {
  afterEach(() => {
    clearUSDaiFundingRecord({
      accountId: ACCOUNT,
      networkId: ARBITRUM,
      vault: VAULT,
    });
  });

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

  it('maps Route C 3-step progress states from live funding record', () => {
    const labels = {
      approve: 'Approve',
      swap: 'Swap',
      mint: 'Mint',
      deposit: 'Deposit',
    };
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
      labels,
    });
    expect(steps.map((s) => [s.label, s.status, s.isRunning])).toEqual([
      ['1. Swap', 'completed', false],
      ['2. Mint', 'current', true],
      ['3. Deposit', 'waiting', false],
    ]);
  });

  it('maps Route A progress with and without swap approval', () => {
    const labels = {
      approve: 'Approve',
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
    ).toEqual(['1. Approve', '2. Deposit']);
  });

  it('saves, reads, and clears funding records by account/network/vault scope', () => {
    const record = createUSDaiFundingPlan({
      id: 'run-2',
      route: 'route_c_pyusd_mint',
      accountId: ACCOUNT,
      accountAddress: ADDRESS,
      networkId: ARBITRUM,
      vault: VAULT,
      amount: '250',
    });
    saveUSDaiFundingRecord(record);
    expect(
      getUSDaiFundingRecord({
        accountId: ACCOUNT,
        networkId: ARBITRUM,
        vault: VAULT.toUpperCase(),
      }),
    ).toEqual(record);

    clearUSDaiFundingRecord({
      accountId: ACCOUNT,
      networkId: ARBITRUM,
      vault: VAULT,
    });
    expect(
      getUSDaiFundingRecord({
        accountId: ACCOUNT,
        networkId: ARBITRUM,
        vault: VAULT,
      }),
    ).toBeUndefined();
  });
});
