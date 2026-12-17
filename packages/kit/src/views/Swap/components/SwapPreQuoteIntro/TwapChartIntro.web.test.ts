import {
  ETwapDemoPhase,
  averageAt,
  layoutChart,
  TWAP_DEMO_TIMELINE as tl,
  twapDemoPhase,
} from './TwapChartIntro.web';

const layout = layoutChart(460, 220);
const filled = layout.parts.slice(0, -1);
const skipped = layout.parts[layout.parts.length - 1];

describe('the TWAP demo', () => {
  it('prices only the last part over the limit', () => {
    // Up is pricier, so a smaller y is a dearer price.
    expect(skipped.y).toBeLessThan(layout.limitY);
    filled.forEach((part) => {
      expect(part.y).toBeGreaterThan(layout.limitY);
    });
  });

  it('draws the price without a corner', () => {
    // A corner, or a sudden change of bend, shows as a jump between the bends
    // of two neighboring stretches of the line.
    const step = 2;
    const bends: number[] = [];
    for (let x = layout.x0 + step; x <= layout.x1 - step; x += step) {
      bends.push(
        layout.priceY(x - step) -
          2 * layout.priceY(x) +
          layout.priceY(x + step),
      );
    }
    const jumps = bends.slice(1).map((bend, i) => Math.abs(bend - bends[i]));
    expect(Math.max(...jumps)).toBeLessThan(0.01);
  });

  it('tells the features in the order of their cells, then the average', () => {
    const told: ETwapDemoPhase[] = [];
    for (let t = 0; t <= tl.rest; t += 10) {
      const phase = twapDemoPhase(t);
      if (told[told.length - 1] !== phase) {
        told.push(phase);
      }
    }
    expect(told).toEqual([
      ETwapDemoPhase.Before,
      ETwapDemoPhase.Split,
      ETwapDemoPhase.Pace,
      ETwapDemoPhase.Protection,
      ETwapDemoPhase.Done,
    ]);
  });

  it('shows the limit before the last part sets off and is skipped', () => {
    const last = filled.length;
    expect(tl.hit(last - 1)).toBeLessThan(tl.guard);
    expect(tl.lift(last)).toBeGreaterThan(tl.guard);
    expect(tl.hit(last)).toBe(tl.skip);
    expect(tl.finish).toBeGreaterThan(tl.skip);
  });

  it('moves the average with each fill, and not with the skipped part', () => {
    filled.forEach((_, index) => {
      const soFar = filled.slice(0, index + 1);
      const mean = soFar.reduce((sum, part) => sum + part.y, 0) / soFar.length;
      // Just before the next part fills, or the limit comes in.
      const next = index + 1 < filled.length ? tl.hit(index + 1) : tl.guard;
      expect(averageAt(next - 1, layout)).toBeCloseTo(mean, 5);
    });
    expect(averageAt(tl.rest, layout)).toBe(averageAt(tl.guard, layout));
  });
});
