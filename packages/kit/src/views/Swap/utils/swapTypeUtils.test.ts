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
  // Every entry that opens the swap form, by the host it mounts in and the
  // type it opens on. Only the Trade page mounts without the modal page type.
  const entries: Array<{
    entry: string;
    isTradePage: boolean;
    swapType: ESwapTabSwitchType;
    shown: boolean;
  }> = [
    {
      entry: 'Trade page, Market',
      isTradePage: true,
      swapType: SWAP,
      shown: true,
    },
    {
      entry: 'Trade page, Limit',
      isTradePage: true,
      swapType: LIMIT,
      shown: true,
    },
    {
      entry: 'Home trade panel',
      isTradePage: false,
      swapType: SWAP,
      shown: false,
    },
    {
      entry: 'Market detail panel',
      isTradePage: false,
      swapType: SWAP,
      shown: false,
    },
    {
      entry: 'Market buy and sell',
      isTradePage: false,
      swapType: SWAP,
      shown: false,
    },
    {
      entry: 'Wallet Swap button',
      isTradePage: false,
      swapType: SWAP,
      shown: false,
    },
    {
      entry: 'Wallet token row',
      isTradePage: false,
      swapType: SWAP,
      shown: false,
    },
    { entry: 'Token detail', isTradePage: false, swapType: SWAP, shown: false },
    {
      entry: 'Send and Receive',
      isTradePage: false,
      swapType: SWAP,
      shown: false,
    },
    {
      entry: 'Earn, Staking and Borrow',
      isTradePage: false,
      swapType: SWAP,
      shown: false,
    },
    {
      entry: 'TWAP order Trade again',
      isTradePage: false,
      swapType: TWAP,
      shown: false,
    },
    // Stays offered so the form is never left on Limit without a way back.
    {
      entry: 'Limit order Trade again',
      isTradePage: false,
      swapType: LIMIT,
      shown: true,
    },
  ];

  it.each(entries)(
    '$entry: shown is $shown',
    ({ isTradePage, swapType, shown }) => {
      expect(shouldShowSwapOrderTypeSelect({ isTradePage, swapType })).toBe(
        shown,
      );
    },
  );
});
