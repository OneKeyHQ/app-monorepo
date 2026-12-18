import { EPageType } from '@onekeyhq/components/src/hocs/PageType/pageType';
import { ESwapTabSwitchType } from '@onekeyhq/shared/types/swap/types';

import {
  getVisibleSwapTabSwitchUpdate,
  shouldShowSwapOrderTypeSelect,
} from './swapTypeUtils';

describe('swapTypeUtils', () => {
  it('updates cached raw Bridge state to visible Swap', () => {
    expect(
      getVisibleSwapTabSwitchUpdate({
        currentSwapType: ESwapTabSwitchType.BRIDGE,
        nextSwapType: ESwapTabSwitchType.BRIDGE,
      }),
    ).toEqual({
      nextVisibleSwapType: ESwapTabSwitchType.SWAP,
      shouldUpdate: true,
    });

    expect(
      getVisibleSwapTabSwitchUpdate({
        currentSwapType: ESwapTabSwitchType.BRIDGE,
        nextSwapType: ESwapTabSwitchType.SWAP,
      }),
    ).toEqual({
      nextVisibleSwapType: ESwapTabSwitchType.SWAP,
      shouldUpdate: true,
    });
  });

  it('does not rewrite visible Swap just because execution is Bridge', () => {
    expect(
      getVisibleSwapTabSwitchUpdate({
        currentSwapType: ESwapTabSwitchType.SWAP,
        nextSwapType: ESwapTabSwitchType.BRIDGE,
      }),
    ).toEqual({
      nextVisibleSwapType: ESwapTabSwitchType.SWAP,
      shouldUpdate: false,
    });
  });

  it('updates when the visible tab changes', () => {
    expect(
      getVisibleSwapTabSwitchUpdate({
        currentSwapType: ESwapTabSwitchType.LIMIT,
        nextSwapType: ESwapTabSwitchType.SWAP,
      }),
    ).toEqual({
      nextVisibleSwapType: ESwapTabSwitchType.SWAP,
      shouldUpdate: true,
    });
  });
});

describe('the Market / Limit switch on each way into the swap form', () => {
  const { SWAP, LIMIT, TWAP } = ESwapTabSwitchType;
  const { modal } = EPageType;
  // Every entry that opens the swap form, by the page type its host passes
  // and the type it opens on. Only the Trade page passes no page type.
  const entries: Array<{
    entry: string;
    pageType?: EPageType;
    swapType: ESwapTabSwitchType;
    shown: boolean;
  }> = [
    {
      entry: 'Trade page, Market',
      pageType: undefined,
      swapType: SWAP,
      shown: true,
    },
    {
      entry: 'Trade page, Limit',
      pageType: undefined,
      swapType: LIMIT,
      shown: true,
    },
    {
      entry: 'Home trade panel',
      pageType: modal,
      swapType: SWAP,
      shown: false,
    },
    {
      entry: 'Market detail panel',
      pageType: modal,
      swapType: SWAP,
      shown: false,
    },
    {
      entry: 'Market buy and sell',
      pageType: modal,
      swapType: SWAP,
      shown: false,
    },
    {
      entry: 'Wallet Swap button',
      pageType: modal,
      swapType: SWAP,
      shown: false,
    },
    {
      entry: 'Wallet token row',
      pageType: modal,
      swapType: SWAP,
      shown: false,
    },
    { entry: 'Token detail', pageType: modal, swapType: SWAP, shown: false },
    {
      entry: 'Send and Receive',
      pageType: modal,
      swapType: SWAP,
      shown: false,
    },
    {
      entry: 'Earn, Staking and Borrow',
      pageType: modal,
      swapType: SWAP,
      shown: false,
    },
    {
      entry: 'TWAP order Trade again',
      pageType: modal,
      swapType: TWAP,
      shown: false,
    },
    // Stays offered so the form is never left on Limit without a way back.
    {
      entry: 'Limit order Trade again',
      pageType: modal,
      swapType: LIMIT,
      shown: true,
    },
  ];

  it.each(entries)(
    '$entry: shown is $shown',
    ({ pageType, swapType, shown }) => {
      expect(shouldShowSwapOrderTypeSelect({ pageType, swapType })).toBe(shown);
    },
  );
});
