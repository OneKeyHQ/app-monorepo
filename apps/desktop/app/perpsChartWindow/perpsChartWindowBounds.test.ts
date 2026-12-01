import {
  PERPS_CHART_WINDOW_DEFAULT_SIZE,
  PERPS_CHART_WINDOW_MIN_SIZE,
  resolvePerpsChartWindowBounds,
} from './perpsChartWindowBounds';

/*
yarn jest apps/desktop/app/perpsChartWindow/perpsChartWindowBounds.test.ts
*/

const laptop = { x: 0, y: 25, width: 1440, height: 875 };
const external = { x: 1440, y: 0, width: 1920, height: 1080 };

describe('resolvePerpsChartWindowBounds', () => {
  it('opens a first window in the bottom right corner of the app screen', () => {
    expect(
      resolvePerpsChartWindowBounds({
        savedBounds: undefined,
        workAreas: [laptop, external],
        defaultWorkArea: external,
      }),
    ).toEqual({
      x: 1440 + 1920 - PERPS_CHART_WINDOW_DEFAULT_SIZE.width - 24,
      y: 1080 - PERPS_CHART_WINDOW_DEFAULT_SIZE.height - 24,
      ...PERPS_CHART_WINDOW_DEFAULT_SIZE,
    });
  });

  it('reopens where the user left the window', () => {
    const savedBounds = { x: 1500, y: 60, width: 600, height: 420 };
    expect(
      resolvePerpsChartWindowBounds({
        savedBounds,
        workAreas: [laptop, external],
        defaultWorkArea: laptop,
      }),
    ).toEqual(savedBounds);
  });

  it('returns to the app screen when the saved screen is gone', () => {
    expect(
      resolvePerpsChartWindowBounds({
        savedBounds: { x: 2600, y: 300, width: 600, height: 420 },
        workAreas: [laptop],
        defaultWorkArea: laptop,
      }),
    ).toEqual({
      x: 1440 - PERPS_CHART_WINDOW_DEFAULT_SIZE.width - 24,
      y: 25 + 875 - PERPS_CHART_WINDOW_DEFAULT_SIZE.height - 24,
      ...PERPS_CHART_WINDOW_DEFAULT_SIZE,
    });
  });

  it('keeps a window that hangs off a screen while its top strip can be grabbed', () => {
    const savedBounds = { x: 1200, y: 700, width: 600, height: 420 };
    expect(
      resolvePerpsChartWindowBounds({
        savedBounds,
        workAreas: [laptop],
        defaultWorkArea: laptop,
      }),
    ).toEqual(savedBounds);
  });

  it('drops a position whose top strip is above every screen', () => {
    expect(
      resolvePerpsChartWindowBounds({
        savedBounds: { x: 200, y: -300, width: 600, height: 420 },
        workAreas: [laptop],
        defaultWorkArea: laptop,
      }).y,
    ).toBe(25 + 875 - PERPS_CHART_WINDOW_DEFAULT_SIZE.height - 24);
  });

  it('never restores a window below its smallest size', () => {
    expect(
      resolvePerpsChartWindowBounds({
        savedBounds: { x: 100.4, y: 100.6, width: 10, height: 10 },
        workAreas: [laptop],
        defaultWorkArea: laptop,
      }),
    ).toEqual({ x: 100, y: 101, ...PERPS_CHART_WINDOW_MIN_SIZE });
  });

  it.each([null, 'bounds', {}, { x: 0, y: 0, width: NaN, height: 300 }])(
    'ignores malformed saved bounds %p',
    (savedBounds) => {
      expect(
        resolvePerpsChartWindowBounds({
          savedBounds,
          workAreas: [laptop],
          defaultWorkArea: laptop,
        }),
      ).toMatchObject(PERPS_CHART_WINDOW_DEFAULT_SIZE);
    },
  );

  it('fits the default window into a screen smaller than it', () => {
    const tiny = { x: 0, y: 0, width: 320, height: 240 };
    expect(
      resolvePerpsChartWindowBounds({
        savedBounds: undefined,
        workAreas: [tiny],
        defaultWorkArea: tiny,
      }),
    ).toEqual({ x: 0, y: 0, width: 320, height: 240 });
  });
});
