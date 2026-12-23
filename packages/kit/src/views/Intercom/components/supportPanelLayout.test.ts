type ILayout = typeof import('./supportPanelLayout');

const load = (platformEnv: Record<string, boolean>) => {
  let layout: ILayout | undefined;
  jest.isolateModules(() => {
    jest.doMock('@onekeyhq/shared/src/platformEnv', () => ({
      __esModule: true,
      default: platformEnv,
    }));
    layout = jest.requireActual<ILayout>('./supportPanelLayout');
  });
  return layout as ILayout;
};

// What stays free, in px: above and below the panel, and at the left of a page
// that has to make room for it.
it.each([
  ['web and extension', { isWeb: true }, 20, 20, 16],
  ['web with a footer', { isWeb: true, isWebDappMode: true }, 20, 55, 16],
  ['macOS, window buttons at the left', { isDesktopMac: true }, 20, 20, 88],
  ['Windows, window buttons at the right', { isDesktopWin: true }, 60, 20, 16],
  ['Linux, window buttons at the right', { isDesktopLinux: true }, 60, 20, 16],
])('covers no window button and no footer: %s', (...row) => {
  const [, platformEnv, top, bottom, left] = row;
  const { FRAME_WIDE_STYLE, BESIDE_PANEL_STYLES } = load(platformEnv);
  expect(FRAME_WIDE_STYLE).toMatchObject({
    right: 20,
    bottom,
    width: 400,
    height: `calc(100% - ${top + bottom}px)`,
  });
  // The page ends 16 px beside the panel.
  expect(BESIDE_PANEL_STYLES).toContain(
    `width: min(90%, calc(100vw - ${left + 16 + 400 + 20}px));`,
  );
});

it('moves the card of a forced update beside the panel and never out of the window', () => {
  expect(load({ isDesktop: true }).BESIDE_PANEL_STYLES).toContain(
    '.onekey-update-dialog { translate: min(0px, max(16px - 50vw + 50%, 50vw - 436px - 50%)) 0; }',
  );
});
