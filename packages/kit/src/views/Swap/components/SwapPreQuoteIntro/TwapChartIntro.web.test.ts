import {
  ETwapDemoPhase,
  layoutChart,
  twapDemoPhase,
  twapDemoTimeline,
} from './TwapChartIntro.web';

// The form takes two parts at least, and the demo draws eight at most.
describe.each([2, 3, 4, 5, 6, 7, 8])('the TWAP demo with %i parts', (count) => {
  const tl = twapDemoTimeline(count);

  it('prices only the last part over the limit', () => {
    const { parts, limitY, averageY } = layoutChart(420, 220, count);
    const last = parts[count - 1];

    // Up is pricier, so a smaller y is a dearer price.
    expect(last.y).toBeLessThan(limitY);
    parts.slice(0, -1).forEach((part) => {
      expect(part.y).toBeGreaterThan(limitY);
    });
    expect(averageY).toBeGreaterThan(limitY);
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
    expect(tl.averageIn).toBeGreaterThan(tl.finish);
  });

  it('shows the limit before the last part sets off and is skipped', () => {
    expect(tl.hit(count - 2)).toBeLessThan(tl.guard);
    expect(tl.lift(count - 1)).toBeGreaterThan(tl.guard);
    expect(tl.hit(count - 1)).toBe(tl.skip);
    expect(tl.finish).toBeGreaterThan(tl.skip);
  });
});
