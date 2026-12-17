import { layoutChart } from './TwapChartIntro.web';

// The intro reads whether its demo has played through the spotlight hook,
// whose module loads the background API and, through it, wagmi's ESM build,
// which jest does not transform. layoutChart needs none of it.
jest.mock('@onekeyhq/kit/src/components/Spotlight', () => ({
  useSpotlight: () => ({
    isFirstVisit: true,
    tourVisited: jest.fn(),
    tourTimes: 0,
  }),
}));

describe('layoutChart', () => {
  // The form takes two parts at least, and the demo draws eight at most.
  it.each([2, 3, 4, 5, 6, 7, 8])(
    'with %i parts, protection skips a later part, over a line above the first',
    (count) => {
      const { parts, skipIndex, thresholdY } = layoutChart(420, count);

      // Up is pricier, so a smaller y is a dearer price.
      expect(skipIndex).toBeGreaterThan(0);
      expect(thresholdY).toBeLessThan(parts[0].y);
      expect(parts[skipIndex].y).toBeLessThan(thresholdY);
    },
  );
});
