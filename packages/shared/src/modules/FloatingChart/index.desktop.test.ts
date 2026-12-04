import './index.desktop';
import { createFloatingChartWindowModule } from './web/floatingChartWindowModule';

jest.mock('./web/floatingChartWindowModule', () => ({
  createFloatingChartWindowModule: jest.fn(() => ({})),
}));

// What the module asked of the window module as it loaded.
const mockOptions = jest.mocked(createFloatingChartWindowModule).mock
  .calls[0]?.[0];

describe('floating chart on desktop', () => {
  const { desktopApi, open } = globalThis;

  afterEach(() => {
    globalThis.desktopApi = desktopApi;
    globalThis.open = open;
  });

  it('is offered by app versions that keep the window on top', () => {
    globalThis.desktopApi = {} as typeof desktopApi;
    expect(mockOptions?.isAvailable()).toBe(false);
    globalThis.desktopApi = {
      supportsFloatingChart: false,
    } as typeof desktopApi;
    expect(mockOptions?.isAvailable()).toBe(false);
    globalThis.desktopApi = {
      supportsFloatingChart: true,
    } as typeof desktopApi;
    expect(mockOptions?.isAvailable()).toBe(true);
  });

  it('names the instrument in the title bar of the window', () => {
    expect(mockOptions?.titleBarShowsTitle).toBe(true);
  });

  it('opens the window the app main process keeps on top', async () => {
    const chartWindow = {} as Window;
    const mockOpen = jest.fn(() => chartWindow as Window | null);
    globalThis.open = mockOpen;
    await expect(
      mockOptions?.requestWindow({ width: 840, height: 550 }),
    ).resolves.toBe(chartWindow);
    expect(mockOpen).toHaveBeenLastCalledWith(
      'about:blank',
      'onekey-floating-chart',
      'width=840,height=550',
    );
    await expect(mockOptions?.requestWindow()).resolves.toBe(chartWindow);
    expect(mockOpen).toHaveBeenLastCalledWith(
      'about:blank',
      'onekey-floating-chart',
      'width=640,height=540',
    );

    // An app that does not allow it.
    mockOpen.mockReturnValueOnce(null);
    await expect(mockOptions?.requestWindow()).rejects.toThrow('unavailable');
  });
});
