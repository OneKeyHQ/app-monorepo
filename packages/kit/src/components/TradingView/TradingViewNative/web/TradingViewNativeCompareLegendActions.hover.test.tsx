/** @jest-environment jsdom */

import type { ReactElement, ReactNode } from 'react';

import { fireEvent, render, screen } from '@testing-library/react';

import { TradingViewNativeCompareLegendActions } from './TradingViewNativeCompareLegendActions';

import type { ITradingViewNativeCompareLegendHitRegion } from '../utils/compareScene';

jest.mock('react-intl', () => ({
  useIntl: () => ({ formatMessage: ({ id }: { id: string }) => id }),
}));

// As the app's popover on web, the menu and a backdrop over the whole page
// render in a portal, which React counts as part of the card that holds the
// list.
jest.mock('@onekeyhq/components', () => {
  const { cloneElement, useState } =
    jest.requireActual<typeof import('react')>('react');
  const { createPortal } =
    jest.requireActual<typeof import('react-dom')>('react-dom');
  function ActionList({
    items,
    onOpenChange,
    renderTrigger,
  }: {
    items: { onPress?: () => void; testID?: string }[];
    onOpenChange?: (isOpen: boolean) => void;
    renderTrigger: ReactElement<{ onPress?: () => void }>;
  }) {
    const [isOpen, setIsOpen] = useState(false);
    const setOpen = (open: boolean) => {
      setIsOpen(open);
      onOpenChange?.(open);
    };
    return (
      <>
        {cloneElement(renderTrigger, { onPress: () => setOpen(true) })}
        {isOpen
          ? createPortal(
              <>
                <button
                  aria-label="backdrop"
                  data-testid="menu-backdrop"
                  type="button"
                  onClick={() => setOpen(false)}
                />
                {items.map((item) => (
                  <button
                    key={item.testID}
                    aria-label={item.testID}
                    data-testid={item.testID}
                    type="button"
                    onClick={() => {
                      item.onPress?.();
                      setOpen(false);
                    }}
                  />
                ))}
              </>,
              document.body,
            )
          : null}
      </>
    );
  }
  return {
    ActionList,
    Icon: () => null,
    IconButton: ({
      onPress,
      testID,
      title,
    }: {
      onPress?: () => void;
      testID?: string;
      title?: string;
    }) => (
      <button
        aria-label={title}
        data-testid={testID}
        type="button"
        onClick={onPress}
      />
    ),
    XStack: ({ children }: { children?: ReactNode }) => <div>{children}</div>,
  };
});

const region: ITradingViewNativeCompareLegendHitRegion = {
  key: 'hyperliquid:mainnet:ETH',
  rect: { height: 24, width: 245, x: 3, y: 363 },
};

function renderCard() {
  const onAction = jest.fn();
  const onLeave = jest.fn();
  render(
    <TradingViewNativeCompareLegendActions
      borderColor="#e5e5e5"
      hidden={false}
      mode="pane"
      onAction={onAction}
      onLeave={onLeave}
      region={region}
    />,
  );
  const card = screen.getByTestId(
    `trading-view-native-compare-legend-${region.key}`,
  );
  // Where the page has the pointer; jsdom keeps no hover state of its own.
  let isPointerOnCard = true;
  jest
    .spyOn(card, 'matches')
    .mockImplementation((selector) =>
      selector === ':hover' ? isPointerOnCard : false,
    );
  const movePointer = (onCard: boolean) => {
    isPointerOnCard = onCard;
  };
  const openMenu = () => {
    fireEvent.click(
      screen.getByTestId('trading-view-native-compare-legend-mode'),
    );
    // The backdrop now lies over the card, so the page has the pointer on
    // the menu's layer, as when the pointer moves on to the menu itself.
    movePointer(false);
  };
  return { card, movePointer, onAction, onLeave, openMenu };
}

describe('TradingViewNativeCompareLegendActions', () => {
  it('goes once a display mode is picked from its menu', () => {
    const { onAction, onLeave, openMenu } = renderCard();
    openMenu();
    const modeButton = screen.getByTestId(
      'trading-view-native-compare-legend-mode',
    );
    const item = screen.getByTestId(
      'trading-view-native-compare-legend-mode-priceScale',
    );
    // React fires no mouse leave on the card for a move onto its menu.
    fireEvent.mouseOut(modeButton, { relatedTarget: item });
    fireEvent.mouseOver(item, { relatedTarget: modeButton });
    expect(onLeave).not.toHaveBeenCalled();

    fireEvent.click(item);

    expect(onAction).toHaveBeenCalledWith({
      key: region.key,
      mode: 'priceScale',
      type: 'mode',
    });
    expect(onLeave).toHaveBeenCalledTimes(1);
  });

  it('goes once its menu is closed by a press elsewhere', () => {
    const { onAction, onLeave, openMenu } = renderCard();
    openMenu();

    fireEvent.click(screen.getByTestId('menu-backdrop'));

    expect(onAction).not.toHaveBeenCalled();
    expect(onLeave).toHaveBeenCalledTimes(1);
  });

  it('stays when its menu closes with the pointer on it', () => {
    const { movePointer, onLeave, openMenu } = renderCard();
    openMenu();
    movePointer(true);

    fireEvent.click(screen.getByTestId('menu-backdrop'));

    expect(onLeave).not.toHaveBeenCalled();
  });

  it('stays while its menu is open, even after a mouse leave', () => {
    const { card, onLeave, openMenu } = renderCard();
    openMenu();

    // As when the pointer leaves the page with the menu open.
    fireEvent.mouseLeave(card);
    expect(onLeave).not.toHaveBeenCalled();

    fireEvent.click(screen.getByTestId('menu-backdrop'));
    expect(onLeave).toHaveBeenCalledTimes(1);
  });

  it('goes when the pointer leaves it with no menu open', () => {
    const { card, onLeave } = renderCard();

    fireEvent.mouseLeave(card);

    expect(onLeave).toHaveBeenCalledTimes(1);
  });
});
