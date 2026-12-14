import { ESwapTabSwitchType } from '@onekeyhq/shared/types/swap/types';

import {
  getSwapTradePaneLayout,
  isProviderListBesideForm,
  isSwapHeaderBesidePane,
} from './swapTradePaneLayout';

type IArgs = Parameters<typeof getSwapTradePaneLayout>[0];

const iPadLandscape: Omit<IArgs, 'swapTypeSwitch'> = {
  isFoldableIPhone: false,
  isIPad: true,
  isTwoColumnWindow: true,
  isStandalonePage: true,
  foldablePhoneWidth: false,
};
const iPadPortrait = { ...iPadLandscape, isTwoColumnWindow: false };
const foldable: Omit<IArgs, 'swapTypeSwitch'> = {
  isFoldableIPhone: true,
  isIPad: false,
  isTwoColumnWindow: false,
  isStandalonePage: true,
  foldablePhoneWidth: false,
};
const phone: Omit<IArgs, 'swapTypeSwitch'> = {
  isFoldableIPhone: false,
  isIPad: false,
  isTwoColumnWindow: false,
  isStandalonePage: true,
  foldablePhoneWidth: false,
};

describe('getSwapTradePaneLayout', () => {
  it.each([
    ESwapTabSwitchType.SWAP,
    ESwapTabSwitchType.BRIDGE,
    ESwapTabSwitchType.LIMIT,
  ])('iPad landscape %s shows the provider pane', (swapTypeSwitch) => {
    expect(
      getSwapTradePaneLayout({ ...iPadLandscape, swapTypeSwitch }),
    ).toEqual({
      usesFoldableWrapper: true,
      providerPane: true,
      chartPane: false,
      twapPane: false,
      hideSecondPane: false,
      capSinglePane: false,
      evenPanes: true,
    });
  });

  it('iPad landscape STOCK shows the chart pane', () => {
    const layout = getSwapTradePaneLayout({
      ...iPadLandscape,
      swapTypeSwitch: ESwapTabSwitchType.STOCK,
    });
    expect(layout.chartPane).toBe(true);
    expect(layout.providerPane).toBe(false);
    expect(layout.hideSecondPane).toBe(false);
  });

  it('iPad landscape TWAP shows the TWAP pane', () => {
    const layout = getSwapTradePaneLayout({
      ...iPadLandscape,
      swapTypeSwitch: ESwapTabSwitchType.TWAP,
    });
    expect(layout.twapPane).toBe(true);
    expect(layout.providerPane).toBe(false);
    expect(layout.hideSecondPane).toBe(false);
  });

  // The form carries what matters, so on an iPad it takes half the row
  // rather than the narrow width it keeps on a foldable's folded screen.
  it.each([ESwapTabSwitchType.STOCK, ESwapTabSwitchType.TWAP])(
    'iPad landscape %s splits the row evenly',
    (swapTypeSwitch) => {
      expect(
        getSwapTradePaneLayout({ ...iPadLandscape, swapTypeSwitch }).evenPanes,
      ).toBe(true);
    },
  );

  it('foldable iPhone STOCK keeps the form at its folded width', () => {
    expect(
      getSwapTradePaneLayout({
        ...foldable,
        swapTypeSwitch: ESwapTabSwitchType.STOCK,
      }).evenPanes,
    ).toBe(false);
  });

  // Portrait keeps the same panes mounted and only hides them, so turning
  // the iPad never swaps the form's parent and remounts it.
  it('iPad portrait SWAP keeps the pane but hides it and fills the page', () => {
    expect(
      getSwapTradePaneLayout({
        ...iPadPortrait,
        swapTypeSwitch: ESwapTabSwitchType.SWAP,
      }),
    ).toEqual({
      usesFoldableWrapper: true,
      providerPane: true,
      chartPane: false,
      twapPane: false,
      hideSecondPane: true,
      capSinglePane: false,
      evenPanes: true,
    });
  });

  it('iPad modal gets no wrapper and no panes', () => {
    expect(
      getSwapTradePaneLayout({
        ...iPadLandscape,
        isStandalonePage: false,
        swapTypeSwitch: ESwapTabSwitchType.SWAP,
      }),
    ).toEqual({
      usesFoldableWrapper: false,
      providerPane: false,
      chartPane: false,
      twapPane: false,
      hideSecondPane: false,
      capSinglePane: false,
      evenPanes: false,
    });
  });

  it.each([ESwapTabSwitchType.LIMIT, ESwapTabSwitchType.TWAP])(
    'foldable iPhone %s has no second pane and is capped',
    (swapTypeSwitch) => {
      expect(getSwapTradePaneLayout({ ...foldable, swapTypeSwitch })).toEqual({
        usesFoldableWrapper: true,
        providerPane: false,
        chartPane: false,
        twapPane: false,
        hideSecondPane: false,
        capSinglePane: true,
        evenPanes: false,
      });
    },
  );

  it('foldable iPhone SWAP shows the provider pane uncapped', () => {
    const layout = getSwapTradePaneLayout({
      ...foldable,
      swapTypeSwitch: ESwapTabSwitchType.SWAP,
    });
    expect(layout.providerPane).toBe(true);
    expect(layout.capSinglePane).toBe(false);
  });

  it('foldable iPhone STOCK shows the chart pane uncapped', () => {
    const layout = getSwapTradePaneLayout({
      ...foldable,
      swapTypeSwitch: ESwapTabSwitchType.STOCK,
    });
    expect(layout.chartPane).toBe(true);
    expect(layout.capSinglePane).toBe(false);
  });

  it('foldable iPhone upright (phone width) is not capped', () => {
    const layout = getSwapTradePaneLayout({
      ...foldable,
      foldablePhoneWidth: true,
      swapTypeSwitch: ESwapTabSwitchType.LIMIT,
    });
    expect(layout.capSinglePane).toBe(false);
  });

  it('phones get no wrapper and no panes', () => {
    expect(
      getSwapTradePaneLayout({
        ...phone,
        swapTypeSwitch: ESwapTabSwitchType.SWAP,
      }),
    ).toEqual({
      usesFoldableWrapper: false,
      providerPane: false,
      chartPane: false,
      twapPane: false,
      hideSecondPane: false,
      capSinglePane: false,
      evenPanes: false,
    });
  });
});

describe('isProviderListBesideForm', () => {
  it('lists the providers beside Swap and Bridge, so their quote row need not open them', () => {
    expect(
      isProviderListBesideForm({
        panelShown: true,
        swapTypeSwitch: ESwapTabSwitchType.SWAP,
      }),
    ).toBe(true);
    expect(
      isProviderListBesideForm({
        panelShown: true,
        swapTypeSwitch: ESwapTabSwitchType.BRIDGE,
      }),
    ).toBe(true);
  });

  it('shows Limit orders beside the form, so the Limit quote row still opens the providers', () => {
    expect(
      isProviderListBesideForm({
        panelShown: true,
        swapTypeSwitch: ESwapTabSwitchType.LIMIT,
      }),
    ).toBe(false);
  });

  it('lists nothing beside the form while the panel is hidden', () => {
    expect(
      isProviderListBesideForm({
        panelShown: false,
        swapTypeSwitch: ESwapTabSwitchType.SWAP,
      }),
    ).toBe(false);
  });
});

describe('isSwapHeaderBesidePane', () => {
  // The tab row keeps to the form's column so the pane beside the form can
  // start at the top of the page, level with the tabs.
  it.each([
    ESwapTabSwitchType.SWAP,
    ESwapTabSwitchType.LIMIT,
    ESwapTabSwitchType.STOCK,
    ESwapTabSwitchType.TWAP,
  ])(
    'keeps the iPad landscape %s header to the form column',
    (swapTypeSwitch) => {
      expect(
        isSwapHeaderBesidePane({
          layout: getSwapTradePaneLayout({ ...iPadLandscape, swapTypeSwitch }),
          focusSwapPro: false,
        }),
      ).toBe(true);
    },
  );

  it('spans the page on an upright iPad, where the pane is hidden', () => {
    expect(
      isSwapHeaderBesidePane({
        layout: getSwapTradePaneLayout({
          ...iPadPortrait,
          swapTypeSwitch: ESwapTabSwitchType.SWAP,
        }),
        focusSwapPro: false,
      }),
    ).toBe(false);
  });

  it('spans the page in Pro mode, which has no pane', () => {
    expect(
      isSwapHeaderBesidePane({
        layout: getSwapTradePaneLayout({
          ...iPadLandscape,
          swapTypeSwitch: ESwapTabSwitchType.SWAP,
        }),
        focusSwapPro: true,
      }),
    ).toBe(false);
  });

  it('spans the page on a foldable iPhone, whose form keeps its folded width', () => {
    expect(
      isSwapHeaderBesidePane({
        layout: getSwapTradePaneLayout({
          ...foldable,
          swapTypeSwitch: ESwapTabSwitchType.SWAP,
        }),
        focusSwapPro: false,
      }),
    ).toBe(false);
  });
});
