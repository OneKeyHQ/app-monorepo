/** @jest-environment jsdom */
import { createElement } from 'react';
import type { ReactNode } from 'react';

import { fireEvent, render, screen } from '@testing-library/react';

import { ProtocolSplit } from './EarnDesktopProtocolSplit';

import type { IEarnDesktopShares } from './earnDesktopHome.utils';

jest.mock('react-intl', () => ({
  useIntl: () => ({ formatMessage: ({ id }: { id: string }) => id }),
}));
jest.mock('react-native-reanimated', () => ({ useReducedMotion: () => true }));
jest.mock('@react-navigation/native', () => ({ useIsFocused: () => true }));
jest.mock('@onekeyhq/kit/src/components/Token', () => ({ Token: () => null }));
jest.mock('@onekeyhq/kit/src/components/NumberSizeableTextWrapper', () => ({
  __esModule: true,
  default: ({ children }: { children?: ReactNode }) => <span>{children}</span>,
}));
jest.mock('@onekeyhq/kit-bg/src/states/jotai/atoms', () => ({
  useSettingsPersistAtom: () => [{ currencyInfo: { symbol: '$' } }],
  useSettingsValuePersistAtom: () => [{ hideValue: false }],
}));
jest.mock('./earnDesktopPressable', () => ({
  buildKeyboardPressProps: (onPress?: () => void) =>
    onPress
      ? {
          tabIndex: 0,
          onKeyDown: (event: { key: string }) => {
            if (event.key === 'Enter') onPress();
          },
        }
      : undefined,
}));
jest.mock('@onekeyhq/components', () => {
  const Box = ({
    children,
    testID,
    role,
    cursor,
    bg,
    opacity,
    tabIndex,
    onPress,
    onHoverIn,
    onHoverOut,
    onFocus,
    onBlur,
    onKeyDown,
  }: {
    children?: ReactNode;
    testID?: string;
    role?: string;
    cursor?: string;
    bg?: string;
    opacity?: number;
    tabIndex?: number;
    onPress?: () => void;
    onHoverIn?: () => void;
    onHoverOut?: () => void;
    onFocus?: () => void;
    onBlur?: () => void;
    onKeyDown?: (event: { key: string }) => void;
  }) =>
    // A plain element carrying the props, a role only where the code gives one
    createElement(
      'div',
      {
        'data-testid': testID,
        role,
        'data-cursor': cursor,
        'data-bg': bg,
        'data-opacity': opacity,
        tabIndex,
        onClick: onPress,
        onMouseEnter: onHoverIn,
        onMouseLeave: onHoverOut,
        onFocus,
        onBlur,
        onKeyDown,
      },
      children,
    );
  return {
    Stack: Box,
    XStack: Box,
    YStack: Box,
    Icon: () => null,
    Skeleton: () => null,
    SizableText: ({ children }: { children?: ReactNode }) => (
      <span>{children}</span>
    ),
    Tooltip: ({
      open,
      renderTrigger,
      renderContent,
    }: {
      open?: boolean;
      renderTrigger: ReactNode;
      renderContent: ReactNode;
    }) => (
      <>
        {renderTrigger}
        {open ? <div data-testid="split-card">{renderContent}</div> : null}
      </>
    ),
    getFontSize: () => 14,
  };
});

const shares: IEarnDesktopShares = {
  top: [
    { key: 'morpho', name: 'Morpho', percent: 60, value: 60 },
    { key: 'spark', name: 'Spark', percent: 30, value: 30 },
  ],
  rest: {
    count: 2,
    percent: 10,
    items: [
      { key: 'lido', name: 'Lido', percent: 6, value: 6 },
      { key: 'pendle', name: 'Pendle', percent: 4, value: 4 },
    ],
  },
  total: 100,
};
const card = () => screen.queryByTestId('split-card');

it('answers a press on the home by showing the card, with nowhere to go', () => {
  render(<ProtocolSplit shares={shares} />);
  const entry = screen.getByTestId('earn-split-entry-morpho');
  // Hover only (D100): no button, no pointer
  expect(entry.getAttribute('role')).toBeNull();
  expect(entry.getAttribute('data-cursor')).toBeNull();
  expect(
    screen.getByTestId('earn-split-segment-morpho').getAttribute('data-cursor'),
  ).toBeNull();
  fireEvent.click(entry);
  expect(card()?.textContent).toContain('Morpho');
  // Still focusable, so the keyboard reaches the card
  expect(entry.getAttribute('tabindex')).toBe('0');
});

it('opens the protocols a share counts where a press navigates', () => {
  const onOpenProtocols = jest.fn();
  render(<ProtocolSplit shares={shares} onOpenProtocols={onOpenProtocols} />);
  const entry = screen.getByTestId('earn-split-entry-spark');
  expect(entry.getAttribute('role')).toBe('button');
  expect(entry.getAttribute('data-cursor')).toBe('pointer');
  fireEvent.click(entry);
  expect(onOpenProtocols).toHaveBeenLastCalledWith(['spark']);
  fireEvent.click(screen.getByTestId('earn-split-segment-__rest'));
  expect(onOpenProtocols).toHaveBeenLastCalledWith(['lido', 'pendle']);
  expect(card()).toBeNull();
});

it('leaves an Escape that ends an IME composition to the input, and folds the card on a plain one', () => {
  render(<ProtocolSplit shares={shares} />);
  fireEvent.mouseEnter(screen.getByTestId('earn-split-segment-morpho'));
  expect(card()).toBeTruthy();
  fireEvent.keyDown(document, { key: 'Escape', isComposing: true });
  expect(card()).toBeTruthy();
  fireEvent.keyDown(document, { key: 'Escape', keyCode: 229 });
  expect(card()).toBeTruthy();
  fireEvent.keyDown(document, { key: 'Escape' });
  expect(card()).toBeNull();
});

// QA 106: the bar had a card of its own over it, which covered the row above
// and jumped sides as the pointer crossed from the bar to the legend
it('shows a share one card, under its legend entry, from the bar too', () => {
  render(<ProtocolSplit shares={shares} />);
  const entry = screen.getByTestId('earn-split-entry-morpho');
  const segment = screen.getByTestId('earn-split-segment-morpho');

  fireEvent.mouseEnter(segment);
  expect(screen.getAllByTestId('split-card')).toHaveLength(1);
  expect(card()?.previousElementSibling).toBe(entry);

  // Crossing from the bar to the entry keeps that card where it is
  fireEvent.mouseLeave(segment);
  fireEvent.mouseEnter(entry);
  expect(screen.getAllByTestId('split-card')).toHaveLength(1);
  expect(card()?.previousElementSibling).toBe(entry);
});

// OK-69079: a share pointed at turned its piece of the bar dark and faded the
// others, so the pointer running along the bar made it flicker. The bar stays
// as it is, as the wallet's DeFi bar does; the card says which share it is
it('keeps the bar as it is while a share is pointed at, from the bar or the legend', () => {
  render(<ProtocolSplit shares={shares} />);
  const tones = () =>
    ['morpho', 'spark', '__rest'].map((key) => {
      const bar = screen.getByTestId(
        `earn-split-segment-${key}`,
      ).firstElementChild;
      return [bar?.getAttribute('data-bg'), bar?.getAttribute('data-opacity')];
    });
  const resting = tones();

  fireEvent.mouseEnter(screen.getByTestId('earn-split-segment-spark'));
  expect(card()?.textContent).toContain('Spark');
  expect(tones()).toEqual(resting);

  fireEvent.mouseLeave(screen.getByTestId('earn-split-segment-spark'));
  fireEvent.mouseEnter(screen.getByTestId('earn-split-entry-morpho'));
  expect(card()?.textContent).toContain('Morpho');
  expect(tones()).toEqual(resting);
});
