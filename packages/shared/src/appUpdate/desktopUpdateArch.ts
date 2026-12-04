// Wire values match EDesktopUpdateArch in server-service-utility/src/entity/app-update/app-version.type.ts.
export enum EDesktopUpdateArch {
  X64 = 'x64',
  Arm64 = 'arm64',
  Universal = 'universal',
}

export function parseDesktopUpdateArch(
  value: unknown,
): EDesktopUpdateArch | undefined {
  return Object.values(EDesktopUpdateArch).find((arch) => arch === value);
}
