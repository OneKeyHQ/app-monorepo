import type { IDesktopSystemInfo } from '../../types/desktop';

type IDesktopSystemInfoProbe = () => Promise<IDesktopSystemInfo>;

let desktopSystemInfoProbe: IDesktopSystemInfoProbe | undefined;

export function registerDesktopSystemInfoProbe(probe: IDesktopSystemInfoProbe) {
  desktopSystemInfoProbe = probe;
}

export function getDesktopSystemInfo() {
  return desktopSystemInfoProbe?.();
}
