import './index.web';
import { createFloatingChartWindowModule } from './web/floatingChartWindowModule';

jest.mock('./web/floatingChartWindowModule', () => ({
  createFloatingChartWindowModule: jest.fn(() => ({})),
}));

// What the module asked of the window module as it loaded.
const mockOptions = jest.mocked(createFloatingChartWindowModule).mock
  .calls[0]?.[0];

type IGlobalWithPictureInPicture = typeof globalThis & {
  documentPictureInPicture?: { requestWindow: jest.Mock };
};

describe('floating chart on the web', () => {
  const global = globalThis as IGlobalWithPictureInPicture;

  afterEach(() => {
    delete global.documentPictureInPicture;
  });

  it('opens a Document Picture-in-Picture window at the size asked for', async () => {
    const chartWindow = {} as Window;
    const requestWindow = jest.fn(async () => chartWindow);
    global.documentPictureInPicture = { requestWindow };
    expect(mockOptions?.isAvailable()).toBe(true);
    await expect(
      mockOptions?.requestWindow({ width: 840, height: 580 }),
    ).resolves.toBe(chartWindow);
    expect(requestWindow).toHaveBeenLastCalledWith({ width: 840, height: 580 });

    // Room for the chart controls without one.
    await expect(mockOptions?.requestWindow()).resolves.toBe(chartWindow);
    expect(requestWindow).toHaveBeenLastCalledWith({ width: 640, height: 540 });
  });

  it('heads the chart itself, as the browser titles the window with the site', () => {
    expect(mockOptions?.titleBarShowsTitle).toBe(false);
  });

  it('is unavailable without Document Picture-in-Picture', async () => {
    expect(mockOptions?.isAvailable()).toBe(false);
    await expect(mockOptions?.requestWindow()).rejects.toThrow('unavailable');
  });
});
