import {
  ETwapDemoPhase,
  averageAt,
  layoutChart,
  twapDemoPhase,
  twapDemoTimeline,
} from './TwapChartIntro.web';

// The form takes two parts at least, and the demo draws eight at most.
describe.each([2, 3, 4, 5, 6, 7, 8])('the TWAP demo with %i parts', (count) => {
  const tl = twapDemoTimeline(count);

  it('prices only the last part over the limit', () => {
    const { parts, limitY } = layoutChart(420, 220, count);
    const last = parts[count - 1];

    // Up is pricier, so a smaller y is a dearer price.
    expect(last.y).toBeLessThan(limitY);
    parts.slice(0, -1).forEach((part) => {
      expect(part.y).toBeGreaterThan(limitY);
    });
  });

  it('tells the features in the order of their cells, then the average', () => {
    const told: ETwapDemoPhase[] = [];
    for (let t = 0; t <= tl.rest; t += 10) {
      const phase = twapDemoPhase(t, tl);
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
    expect(tl.hit(count - 2)).toBeLessThan(tl.guard);
    expect(tl.lift(count - 1)).toBeGreaterThan(tl.guard);
    expect(tl.hit(count - 1)).toBe(tl.skip);
    expect(tl.finish).toBeGreaterThan(tl.skip);
  });

  it('moves the average with each fill, and not with the skipped part', () => {
    const layout = layoutChart(420, 220, count);
    const filled = layout.parts.slice(0, -1);
    filled.forEach((_, index) => {
      const soFar = filled.slice(0, index + 1);
      const mean = soFar.reduce((sum, part) => sum + part.y, 0) / soFar.length;
      // Just before the next part fills, or the limit comes in.
      const next = index + 1 < filled.length ? tl.hit(index + 1) : tl.guard;
      expect(averageAt(next - 1, layout, tl)).toBeCloseTo(mean, 1);
    });
    expect(averageAt(tl.rest, layout, tl)).toBeCloseTo(
      averageAt(tl.guard, layout, tl),
      5,
    );
  });
});
