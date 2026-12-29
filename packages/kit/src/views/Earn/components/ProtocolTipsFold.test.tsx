/** @jest-environment jsdom */
import type { ReactNode } from 'react';

import { act, fireEvent, render, screen } from '@testing-library/react';

import {
  PROTOCOL_TIPS_FOLD_MS,
  ProtocolTipsFold,
  getProtocolTips,
  pickLeadProtocolTip,
  useProtocolTipsExpansion,
} from './ProtocolTipsFold';

import type { IProtocolTipItem } from './ProtocolTipsFold';

type ILayout = (event: { nativeEvent: { layout: { height: number } } }) => void;
// What the fold's own box is laid out by, as the height transition tells it
let mockLayout: ILayout | undefined;
jest.mock('@onekeyhq/components', () => ({
  HeightTransition: ({
    children,
    hide,
    duration,
  }: {
    children?: ReactNode;
    hide?: boolean;
    duration?: number;
  }) => (
    <div data-testid="fold" data-hide={String(hide)} data-duration={duration}>
      {children}
    </div>
  ),
  YStack: ({
    children,
    height,
    onLayout,
  }: {
    children?: ReactNode;
    height?: number;
    onLayout?: ILayout;
  }) => {
    mockLayout = onLayout;
    return (
      <div data-testid="laid" data-height={height}>
        {children}
      </div>
    );
  },
}));

const tip = (title: string, showDefault?: boolean): IProtocolTipItem => ({
  title: { text: title },
  description: { text: `${title} text` },
  showDefault,
});
const two = [tip('Yield'), tip('Redemption', true)];
const draw = (tips: IProtocolTipItem[], isExpanded: boolean) => (
  <ProtocolTipsFold tips={tips} isExpanded={isExpanded}>
    {(shown) => (
      <div data-testid="shown" data-whole={String(shown.isWhole)}>
        {shown.tips.map((item) => item.title.text).join(',')}
      </div>
    )}
  </ProtocolTipsFold>
);
const layOut = (height: number) =>
  act(() => mockLayout?.({ nativeEvent: { layout: { height } } }));
const shown = () => screen.getByTestId('shown');
const isWhole = () => shown().getAttribute('data-whole') === 'true';
const laidHeight = () => screen.getByTestId('laid').getAttribute('data-height');
// A little longer than the fold moves: its edge is up by then
const settle = () =>
  act(() => jest.advanceTimersByTime(PROTOCOL_TIPS_FOLD_MS + 60));

beforeEach(() => {
  jest.useFakeTimers();
  mockLayout = undefined;
});
afterEach(() => {
  jest.useRealTimers();
});

it('keeps the tips that say something, and leads with the flagged one, else the first', () => {
  const tips = getProtocolTips({
    tips: [
      { title: { text: '' }, description: { text: 'No title' } },
      { title: { text: 'No text' }, description: { text: '' } },
      ...two,
    ],
  });
  expect(tips.map((item) => item.title.text)).toEqual(['Yield', 'Redemption']);
  expect(pickLeadProtocolTip(tips)?.title.text).toBe('Redemption');
  expect(pickLeadProtocolTip([tip('Yield'), tip('Risk')])?.title.text).toBe(
    'Yield',
  );
  expect(pickLeadProtocolTip([])).toBeUndefined();
  expect(getProtocolTips(undefined)).toEqual([]);
});

it('starts shut for every other set of tips, and never brings an old opening back', () => {
  function Probe({ tips }: { tips: IProtocolTipItem[] }) {
    const { isExpanded, toggle } = useProtocolTipsExpansion(tips);
    return (
      <button type="button" onClick={toggle}>
        {isExpanded ? 'open' : 'shut'}
      </button>
    );
  }
  const view = render(<Probe tips={two} />);
  const button = screen.getByRole('button');
  expect(button.textContent).toBe('shut');
  fireEvent.click(button);
  expect(button.textContent).toBe('open');
  view.rerender(<Probe tips={[two[0]]} />);
  expect(button.textContent).toBe('shut');
  view.rerender(<Probe tips={two} />);
  expect(button.textContent).toBe('shut');
  fireEvent.click(button);
  fireEvent.click(button);
  expect(button.textContent).toBe('shut');
});

it('is whole at once when opened, and moves as long as its own timing says', () => {
  const view = render(draw(two, false));
  expect(isWhole()).toBe(false);
  expect(screen.getByTestId('fold').getAttribute('data-duration')).toBe(
    String(PROTOCOL_TIPS_FOLD_MS),
  );
  view.rerender(draw(two, true));
  expect(isWhole()).toBe(true);
  expect(laidHeight()).toBeNull();
});

it('keeps its words whole while it shuts, laid out as high as it will be shut, and cuts them once its edge is up', () => {
  const view = render(draw(two, false));
  layOut(84);
  view.rerender(draw(two, true));
  // Opened, its height is not the shut one's to keep
  layOut(200);
  view.rerender(draw(two, false));
  expect(isWhole()).toBe(true);
  expect(laidHeight()).toBe('84');
  act(() => jest.advanceTimersByTime(PROTOCOL_TIPS_FOLD_MS - 20));
  expect(isWhole()).toBe(true);
  settle();
  expect(isWhole()).toBe(false);
  expect(laidHeight()).toBeNull();
});

it('cuts at once where it was never laid out shut', () => {
  const view = render(draw(two, true));
  view.rerender(draw(two, false));
  expect(isWhole()).toBe(false);
});

it('stays whole when it is opened again before it has shut', () => {
  const view = render(draw(two, false));
  layOut(84);
  view.rerender(draw(two, true));
  view.rerender(draw(two, false));
  act(() => jest.advanceTimersByTime(100));
  view.rerender(draw(two, true));
  settle();
  expect(isWhole()).toBe(true);
  expect(laidHeight()).toBeNull();
});

it('starts other tips cut, with nothing held over from the ones before', () => {
  const view = render(draw(two, false));
  layOut(84);
  view.rerender(draw(two, true));
  view.rerender(draw([tip('Risk')], false));
  expect(shown().textContent).toBe('Risk');
  expect(isWhole()).toBe(false);
  expect(laidHeight()).toBeNull();
});

it('shuts over the last tips when none is left, and lets them go once it is shut', () => {
  const view = render(draw(two, false));
  expect(screen.getByTestId('fold').getAttribute('data-hide')).toBe('false');
  view.rerender(draw([], false));
  expect(screen.getByTestId('fold').getAttribute('data-hide')).toBe('true');
  expect(shown().textContent).toBe('Yield,Redemption');
  settle();
  expect(screen.queryByTestId('shown')).toBeNull();
  // The next ones grow in from nothing
  view.rerender(draw([tip('Risk')], false));
  expect(shown().textContent).toBe('Risk');
  expect(screen.getByTestId('fold').getAttribute('data-hide')).toBe('false');
});
