import {
  ESwapDemoPhase,
  swapDemoPhase,
  swapDemoTimeline,
} from './SwapFlowIntro.web';

// The spotlight module loads the background API and, through it, wagmi's ESM
// build, which jest does not transform.
jest.mock('@onekeyhq/kit/src/components/Spotlight', () => ({
  useSpotlight: () => ({ isFirstVisit: false, tourVisited: jest.fn() }),
}));

describe('the Swap demo', () => {
  const tl = swapDemoTimeline();

  it('tells the features in the order of their cells, then completes', () => {
    const told: ESwapDemoPhase[] = [];
    for (let t = 0; t <= tl.rest; t += 10) {
      const phase = swapDemoPhase(t, tl);
      if (told[told.length - 1] !== phase) {
        told.push(phase);
      }
    }
    expect(told).toEqual([
      ESwapDemoPhase.Before,
      ESwapDemoPhase.Liquidity,
      ESwapDemoPhase.Routing,
      ESwapDemoPhase.Shield,
      ESwapDemoPhase.Done,
    ]);
  });

  it('keeps every quote lit for one to two seconds before it picks one', () => {
    const lit = tl.pick - tl.back;
    expect(lit).toBeGreaterThanOrEqual(1000);
    expect(lit).toBeLessThanOrEqual(2000);
  });

  it('shows the shield before the route goes on to the check', () => {
    expect(tl.shieldIn).toBeGreaterThan(tl.guard);
    expect(tl.finish).toBeGreaterThan(tl.shieldIn);
    expect(tl.done).toBeGreaterThan(tl.finish);
  });
});
