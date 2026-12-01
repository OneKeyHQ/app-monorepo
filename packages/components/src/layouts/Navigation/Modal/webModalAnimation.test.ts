import { syncWebModalNavigationStyles } from './webModalAnimation';

import type { IWebModalAnimatedElement } from './webModalAnimation';

function createElement({
  width = 640,
  height = 640,
  connected = true,
}: {
  width?: number;
  height?: number;
  connected?: boolean;
} = {}): IWebModalAnimatedElement {
  return {
    isConnected: connected,
    offsetWidth: width,
    offsetHeight: height,
    style: {},
  };
}

describe('syncWebModalNavigationStyles', () => {
  it('applies desktop backdrop and scale/peek styles after switching from narrow to wide', () => {
    const backdrop = createElement();
    const modal1 = createElement();
    const modal2 = createElement();
    const views: Array<IWebModalAnimatedElement | undefined> = [];
    views[1] = modal1;
    views[2] = modal2;

    // Initial narrow-mode state: backdrop hidden, active modal translated to 0.
    syncWebModalNavigationStyles({
      newIndex: 1,
      isGtMd: false,
      screenHeight: 800,
      backdrop,
      views,
      disableScaleList: [],
    });
    expect(backdrop.style.opacity).toBe('0');
    expect(modal1.style.transform).toBe('translateY(0px)');
    expect(modal2.style.transform).toBe('translateY(800px)');

    // Resize to wide mode while modal1 is active and modal2 is dismissed.
    syncWebModalNavigationStyles({
      newIndex: 1,
      isGtMd: true,
      screenHeight: 800,
      backdrop,
      views,
      disableScaleList: [],
    });
    expect(backdrop.style.opacity).toBe('1');
    expect(modal1.style.opacity).toBe('1');
    expect(modal1.style.transform).toBe('translateY(0px) scale(1)');
    expect(modal2.style.opacity).toBe('0');
    expect(modal2.style.transform).toBe('scale(0.95)');

    // Dismissing the last modal in wide mode fades out the backdrop.
    syncWebModalNavigationStyles({
      newIndex: 0,
      isGtMd: true,
      screenHeight: 800,
      backdrop,
      views,
      disableScaleList: [],
    });
    expect(backdrop.style.opacity).toBe('0');
    expect(modal1.style.opacity).toBe('0');
    expect(modal1.style.transform).toBe('scale(0.95)');
  });

  it('clears desktop backdrop, opacity, and morph overrides when switching from wide to narrow', () => {
    const backdrop = createElement();
    const modal1 = createElement({ width: 640, height: 640 });
    const modal2 = createElement({ width: 880, height: 700 });
    const views: Array<IWebModalAnimatedElement | undefined> = [];
    views[1] = modal1;
    views[2] = modal2;

    // Wide mode with modal2 dismissed (morphs to modal1 size, opacity 0).
    syncWebModalNavigationStyles({
      newIndex: 1,
      isGtMd: true,
      screenHeight: 800,
      backdrop,
      views,
      disableScaleList: [],
    });
    expect(backdrop.style.opacity).toBe('1');
    expect(modal2.style.opacity).toBe('0');
    expect(modal2.style.maxWidth).toBe('640px');
    expect(modal2.style.maxHeight).toBe('640px');

    // Switch to narrow mode: backdrop hides, opacity and size overrides reset.
    syncWebModalNavigationStyles({
      newIndex: 1,
      isGtMd: false,
      screenHeight: 750,
      backdrop,
      views,
      disableScaleList: [],
    });
    expect(backdrop.style.opacity).toBe('0');
    expect(modal1.style.opacity).toBe('1');
    expect(modal1.style.transform).toBe('translateY(0px)');
    expect(modal2.style.opacity).toBe('1');
    expect(modal2.style.transform).toBe('translateY(750px)');
    expect(modal2.style.maxWidth).toBe('');
    expect(modal2.style.maxHeight).toBe('');
  });

  it('preserves disableEnterScaleAnimation behavior for depth 0 vs stacked background', () => {
    const backdrop = createElement();
    const modal1 = createElement();
    const modal2 = createElement();
    const views: Array<IWebModalAnimatedElement | undefined> = [];
    views[1] = modal1;
    views[2] = modal2;
    const disableScaleList: Array<boolean | undefined> = [];
    disableScaleList[1] = true;

    syncWebModalNavigationStyles({
      newIndex: 1,
      isGtMd: true,
      screenHeight: 800,
      backdrop,
      views,
      disableScaleList,
    });
    expect(modal1.style.transform).toBe('');

    syncWebModalNavigationStyles({
      newIndex: 2,
      isGtMd: true,
      screenHeight: 800,
      backdrop,
      views,
      disableScaleList,
    });
    expect(modal1.style.transform).toBe('translateY(-30px) scale(0.95)');
  });
});
