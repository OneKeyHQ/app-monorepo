import { EDesktopUpdateArch, parseDesktopUpdateArch } from './type';

describe('desktop update architecture wire values', () => {
  it.each([
    ['x64', EDesktopUpdateArch.X64],
    ['arm64', EDesktopUpdateArch.Arm64],
    ['universal', EDesktopUpdateArch.Universal],
  ])('parses %s as the matching enum member', (input, expected) => {
    expect(parseDesktopUpdateArch(input)).toBe(expected);
  });

  it.each([
    { input: 'amd64' },
    { input: 'x86_64' },
    { input: undefined },
    { input: ['x64'] },
    { input: {} },
  ])('rejects values outside the wire enum ($input)', ({ input }) => {
    expect(parseDesktopUpdateArch(input)).toBeUndefined();
  });
});
