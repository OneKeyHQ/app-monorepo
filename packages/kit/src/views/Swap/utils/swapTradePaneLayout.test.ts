import { ESwapTabSwitchType } from '@onekeyhq/shared/types/swap/types';

import { getSwapTradePaneLayout } from './swapTradePaneLayout';

const IPAD_TABS = [
  ESwapTabSwitchType.SWAP,
  ESwapTabSwitchType.BRIDGE,
  ESwapTabSwitchType.LIMIT,
  ESwapTabSwitchType.STOCK,
  ESwapTabSwitchType.TWAP,
];

function getLayout(
  device: 'iPadLandscape' | 'iPadPortrait' | 'foldable' | 'phone',
  swapTypeSwitch: ESwapTabSwitchType,
  options?: Partial<Parameters<typeof getSwapTradePaneLayout>[0]>,
) {
  return getSwapTradePaneLayout({
    isTablet: device.startsWith('iPad'),
    isFoldable: device === 'foldable',
    isTwoColumnWindow: device === 'iPadLandscape',
    isStandalonePage: true,
    foldablePhoneWidth: false,
    swapTypeSwitch,
    focusSwapPro: false,
    ...options,
  });
}

describe('getSwapTradePaneLayout', () => {
  // The form carries what matters, so on an iPad it takes half the row rather
  // than the narrow width it keeps on a foldable's folded screen. The tab row
  // keeps to the form's column, so the pane can start level with the tabs.
  it.each(IPAD_TABS)(
    'iPad landscape %s shares the row with a pane level with the tabs',
    (swapTypeSwitch) => {
      expect(getLayout('iPadLandscape', swapTypeSwitch)).toEqual({
        usesPaneWrapper: true,
        pane: { isHidden: false, isEven: true, topInset: 64 },
        capSinglePane: false,
      });
    },
  );

  // Portrait keeps the same panes mounted and only hides them, so turning
  // the iPad never swaps the form's parent and remounts it.
  it.each(IPAD_TABS)(
    'iPad portrait %s keeps the pane but hides it, and caps the column on a large iPad',
    (swapTypeSwitch) => {
      expect(getLayout('iPadPortrait', swapTypeSwitch)).toEqual({
        usesPaneWrapper: true,
        pane: {
          isHidden: true,
          isEven: true,
          topInset: 0,
          maxPageWidth: 840,
        },
        capSinglePane: false,
      });
    },
  );

  it('the header spans the page in Pro mode, which has no pane', () => {
    expect(
      getLayout('iPadLandscape', ESwapTabSwitchType.LIMIT, {
        focusSwapPro: true,
      }).pane?.topInset,
    ).toBe(0);
  });

  it('Pro mode spans the page of an upright iPad', () => {
    expect(
      getLayout('iPadPortrait', ESwapTabSwitchType.LIMIT, {
        focusSwapPro: true,
      }).pane,
    ).toEqual({ isHidden: true, isEven: true, topInset: 0 });
  });

  it.each([
    ESwapTabSwitchType.SWAP,
    ESwapTabSwitchType.BRIDGE,
    ESwapTabSwitchType.STOCK,
  ])(
    'foldable %s keeps the form at its folded width, under a full header',
    (swapTypeSwitch) => {
      expect(getLayout('foldable', swapTypeSwitch)).toEqual({
        usesPaneWrapper: true,
        pane: { isHidden: false, isEven: false, topInset: 0 },
        capSinglePane: false,
      });
    },
  );

  it.each([ESwapTabSwitchType.LIMIT, ESwapTabSwitchType.TWAP])(
    'foldable %s has no second pane and is capped',
    (swapTypeSwitch) => {
      expect(getLayout('foldable', swapTypeSwitch)).toEqual({
        usesPaneWrapper: true,
        pane: undefined,
        capSinglePane: true,
      });
    },
  );

  it('foldable upright (phone width) is not capped', () => {
    expect(
      getLayout('foldable', ESwapTabSwitchType.LIMIT, {
        foldablePhoneWidth: true,
      }).capSinglePane,
    ).toBe(false);
  });

  it.each([
    ['iPad modal', getLayout.bind(null, 'iPadLandscape'), false],
    ['phone', getLayout.bind(null, 'phone'), true],
  ])('%s gets no wrapper and no pane', (_name, layout, isStandalonePage) => {
    expect(layout(ESwapTabSwitchType.SWAP, { isStandalonePage })).toEqual({
      usesPaneWrapper: false,
      pane: undefined,
      capSinglePane: false,
    });
  });

  // Android counts an unfolded foldable as a tablet as well.
  it('lays an Android foldable out as a foldable iPhone', () => {
    expect(
      getLayout('foldable', ESwapTabSwitchType.SWAP, { isTablet: true }),
    ).toEqual(getLayout('foldable', ESwapTabSwitchType.SWAP));
  });

  it('gives a page the same pane on every render', () => {
    expect(getLayout('iPadLandscape', ESwapTabSwitchType.SWAP).pane).toBe(
      getLayout('iPadLandscape', ESwapTabSwitchType.SWAP).pane,
    );
  });
});
