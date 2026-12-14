import {
  getFloatingChartWindowOptions,
  setupFloatingChartWindow,
} from './floatingChartWindow';

import type { BrowserWindow, Rectangle } from 'electron';

const WORK_AREA = { x: 0, y: 25, width: 1440, height: 875 };

jest.mock('electron', () => ({
  screen: {
    getAllDisplays: () => [{ workArea: WORK_AREA }],
    getDisplayMatching: () => ({ workArea: WORK_AREA }),
  },
}));
jest.mock('./store', () => ({ getTheme: () => 'dark' }));
jest.mock('./utils', () => ({ getBackgroundColor: () => '#000000' }));

// A child window the page opened, `bounds` large.
function createWindows(bounds: Rectangle) {
  const mainFrame = {};
  const noop = () => undefined;
  const chartWindow = {
    bounds,
    getBounds() {
      return this.bounds;
    },
    setBounds: jest.fn(function setBounds(
      this: { bounds: Rectangle },
      next: Rectangle,
    ) {
      this.bounds = next;
    }),
    destroy: jest.fn(),
    removeMenu: noop,
    setAlwaysOnTop: noop,
    showInactive: jest.fn(),
    once: noop,
    isDestroyed: () => false,
    webContents: {
      opener: mainFrame,
      setWindowOpenHandler: noop,
      on: noop,
    },
  };
  const mainWindow = {
    getBounds: () => WORK_AREA,
    once: noop,
    webContents: { mainFrame, once: noop },
  };
  return {
    chartWindow,
    mainWindow: mainWindow as unknown as BrowserWindow,
  };
}

describe('floating chart window', () => {
  it('opens at the size the page asks for, above its smallest size', () => {
    expect(getFloatingChartWindowOptions('width=840,height=550')).toMatchObject(
      { width: 840, height: 550, useContentSize: true },
    );
    expect(getFloatingChartWindowOptions('width=100,height=50')).toMatchObject({
      width: 320,
      height: 280,
    });
    // An app page from before the size was given.
    expect(getFloatingChartWindowOptions('')).toMatchObject({
      width: 640,
      height: 540,
    });
    expect(getFloatingChartWindowOptions('width=abc,height=-3')).toMatchObject({
      width: 640,
      height: 540,
    });
  });

  it('opens at the bottom right of the screen, no larger than it', () => {
    const fits = createWindows({ x: 0, y: 0, width: 840, height: 578 });
    setupFloatingChartWindow(
      fits.chartWindow as unknown as BrowserWindow,
      fits.mainWindow,
    );
    expect(fits.chartWindow.setBounds).toHaveBeenCalledWith({
      x: 1440 - 840 - 24,
      y: 25 + 875 - 578 - 24,
      width: 840,
      height: 578,
    });
    expect(fits.chartWindow.showInactive).toHaveBeenCalled();
  });

  it('keeps a chart larger than the screen on it', () => {
    const tooLarge = createWindows({ x: 0, y: 0, width: 1600, height: 1000 });
    setupFloatingChartWindow(
      tooLarge.chartWindow as unknown as BrowserWindow,
      tooLarge.mainWindow,
    );
    expect(tooLarge.chartWindow.setBounds).toHaveBeenCalledWith({
      x: 24,
      y: 25 + 24,
      width: 1440 - 48,
      height: 875 - 48,
    });
  });
});
