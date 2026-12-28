// How the window's frame was left, kept on this computer: the sidebar's width and whether it is hidden, and whether the Swap
// panel is open beside Wallet. Read by the app (kit/src/components/DesktopFrame/frame.ts) and, for the first frame, by the
// window's preload.

// The width a new window starts at; double-clicking the sidebar's edge returns to it.
export const SIDEBAR_WIDTH = 220;
// 190 is where the buttons at the top stand 5 apart; any narrower and they overlap.
export const WIDTH_RANGE = { min: 190, max: 300 } as const;

export type IFrame = { collapsed: boolean; width: number; swapPanel: boolean };

export const FRAME_KEY = '$onekey_desktop_frame';
const DEFAULTS: IFrame = {
  collapsed: false,
  width: SIDEBAR_WIDTH,
  swapPanel: false,
};

export const clampWidth = (value: number) =>
  Math.round(Math.min(WIDTH_RANGE.max, Math.max(WIDTH_RANGE.min, value)));

export function loadFrame(): IFrame {
  try {
    const saved = JSON.parse(
      localStorage.getItem(FRAME_KEY) ?? '{}',
    ) as Partial<IFrame>;
    return {
      collapsed: saved.collapsed === true,
      width: clampWidth(Number(saved.width) || SIDEBAR_WIDTH),
      swapPanel: saved.swapPanel === true,
    };
  } catch {
    return DEFAULTS;
  }
}
