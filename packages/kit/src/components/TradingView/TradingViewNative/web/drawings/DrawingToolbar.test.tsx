/** @jest-environment jsdom */

import { cloneElement, createElement, useEffect, useRef } from 'react';
import type { HTMLAttributes, ReactElement, ReactNode } from 'react';

import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react';

import { ETranslations } from '@onekeyhq/shared/src/locale';
import appStorage from '@onekeyhq/shared/src/storage/appStorage';

import { DrawingToolbar } from './DrawingToolbar';
import { useChartDrawings } from './useChartDrawings';

import type { IDrawingStyle, IDrawingTool } from './model';

const mockPreferences = new Map<string, unknown>();

jest.mock('@onekeyhq/shared/src/storage/appStorage', () => ({
  __esModule: true,
  default: {
    getItem: jest.fn(async () => null),
    setItem: jest.fn(async () => undefined),
    syncStorage: {
      getBoolean: (key: string) => mockPreferences.get(key),
      set: (key: string, value: unknown) => mockPreferences.set(key, value),
    },
  },
}));

jest.mock('react-intl', () => ({
  useIntl: () => ({ formatMessage: ({ id }: { id: string }) => id }),
}));

jest.mock('@onekeyhq/components', () => {
  function Box({
    children,
    render: element,
    testID,
    onPress,
    ...props
  }: HTMLAttributes<HTMLElement> & {
    render?: ReactElement<HTMLAttributes<HTMLElement>> | string;
    testID?: string;
    onPress?: () => void;
    disabled?: boolean;
    opacity?: number;
    children?: ReactNode;
  }) {
    // Like the real components, an unset prop keeps what `render` provides.
    const attributes = Object.fromEntries(
      Object.entries({
        'data-testid': testID,
        'aria-expanded': props['aria-expanded'],
        'aria-label': props['aria-label'],
        role: props.role,
        disabled: props.disabled,
        style: { ...props.style, opacity: props.opacity },
        onClick: onPress,
      }).filter(([, value]) => value !== undefined),
    );
    if (typeof element === 'string') {
      return createElement(element, attributes, children);
    }
    return element ? (
      cloneElement(element, attributes, children)
    ) : (
      <div {...attributes}>{children}</div>
    );
  }
  return {
    Button: Box,
    ButtonFrame: Box,
    IconButton: Box,
    ScrollView: Box,
    SizableText: Box,
    Stack: Box,
    XStack: Box,
    YStack: Box,
    Icon: () => null,
    useTheme: () => ({
      iconActive: { val: '#fff' },
      iconSubdued: { val: '#888' },
    }),
  };
});

function Toolbar({
  coin,
  enabled = false,
  isCollapsed,
  onCollapsedChange,
  toolsContainer,
  tool,
  stamp,
  select,
}: {
  coin: string;
  enabled?: boolean;
  isCollapsed?: boolean;
  onCollapsedChange?: (isCollapsed: boolean) => void;
  toolsContainer?: HTMLElement | null;
  /** Armed once the drawings are ready, with `stamp` as its style. */
  tool?: IDrawingTool;
  stamp?: IDrawingStyle['stamp'];
  /** Saved drawings selected together once they are ready, in this order. */
  select?: readonly string[];
}) {
  const controller = useChartDrawings({
    enabled,
    projectionRef: useRef(null),
    redrawRef: useRef(() => undefined),
    rootRef: useRef(null),
    storageKey: coin,
  });
  const { selectTool, changeStyle, selectDrawing } = controller;
  const { ready } = controller.state;
  useEffect(() => {
    if (!ready || !tool) return;
    selectTool(tool);
    if (stamp) changeStyle({ stamp });
  }, [changeStyle, ready, selectTool, stamp, tool]);
  useEffect(() => {
    if (!ready) return;
    select?.forEach((id, index) => selectDrawing(id, index > 0));
  }, [ready, select, selectDrawing]);
  return (
    <DrawingToolbar
      controller={controller}
      mainChartBottomInset={0}
      toolsContainer={toolsContainer}
      isCollapsed={isCollapsed}
      onCollapsedChange={onCollapsedChange}
    />
  );
}

const trendLabel = ETranslations.market_drawing_tool_trend__title;

beforeEach(() => {
  mockPreferences.clear();
  jest.mocked(appStorage.getItem).mockResolvedValue(null);
});

it('restores the collapsed toolbar before rendering a different symbol or interval', () => {
  const first = render(<Toolbar key="BTC:60" coin="BTC" />);
  fireEvent.click(screen.getByTestId('chart-drawing-toolbar-toggle'));
  expect(
    screen.getByTestId('chart-drawing-toolbar').getAttribute('data-collapsed'),
  ).toBe('true');

  first.rerender(<Toolbar key="ETH:60" coin="ETH" />);
  expect(
    screen.getByTestId('chart-drawing-toolbar').getAttribute('data-collapsed'),
  ).toBe('true');

  first.rerender(<Toolbar key="ETH:15" coin="ETH" />);
  expect(
    screen.getByTestId('chart-drawing-toolbar').getAttribute('data-collapsed'),
  ).toBe('true');

  fireEvent.click(screen.getByTestId('chart-drawing-toolbar-toggle'));
  first.unmount();
  render(<Toolbar coin="BTC" />);
  expect(
    screen.getByTestId('chart-drawing-toolbar').getAttribute('data-collapsed'),
  ).toBe('false');
});

it('follows a collapse state its owner keeps and leaves the preference to it', () => {
  const onCollapsedChange = jest.fn();
  const { rerender } = render(
    <Toolbar coin="BTC" isCollapsed onCollapsedChange={onCollapsedChange} />,
  );
  const collapsed = () =>
    screen.getByTestId('chart-drawing-toolbar').getAttribute('data-collapsed');
  expect(collapsed()).toBe('true');

  fireEvent.click(screen.getByTestId('chart-drawing-toolbar-toggle'));

  // A split view keeps one state for its column, whichever chart's tools it
  // shows, and stores the preference itself.
  expect(onCollapsedChange).toHaveBeenCalledWith(false);
  expect(collapsed()).toBe('true');
  expect(mockPreferences.size).toBe(0);
  rerender(
    <Toolbar
      coin="BTC"
      isCollapsed={false}
      onCollapsedChange={onCollapsedChange}
    />,
  );
  expect(collapsed()).toBe('false');
});

it('keeps drawing tool icons at full opacity while another coin restores its drawings', async () => {
  const { rerender } = render(<Toolbar key="BTC" coin="BTC" enabled />);
  await waitFor(() =>
    expect(
      screen
        .getByRole('button', {
          name: ETranslations.market_drawing_tool_trend__title,
        })
        .hasAttribute('disabled'),
    ).toBe(false),
  );
  let resolveDrawings: (value: string | null) => void = () => undefined;
  const pendingDrawings = new Promise<string | null>((resolve) => {
    resolveDrawings = resolve;
  });
  jest.spyOn(appStorage, 'getItem').mockReturnValue(pendingDrawings);

  rerender(<Toolbar key="ETH" coin="ETH" enabled />);
  for (const name of [
    ETranslations.market_drawing_tool_trend__title,
    ETranslations.market_drawing_tool_fib__title,
    ETranslations.market_drawing_tool_xabcd__title,
    ETranslations.market_drawing_tool_price_range__title,
    ETranslations.market_drawing_tool_rectangle__title,
    ETranslations.market_drawing_tool_text__title,
    ETranslations.market_drawing_tool_emoji__title,
    ETranslations.market_drawing_tool_measure__title,
  ]) {
    for (const button of screen.getAllByRole('button', { name })) {
      expect(button.hasAttribute('disabled')).toBe(true);
      expect(getComputedStyle(button).opacity).toBe('1');
    }
  }
  const undo = screen.getByRole('button', {
    name: new RegExp(`^${ETranslations.menu_undo} \\(`),
  });
  expect(undo.hasAttribute('disabled')).toBe(true);
  expect(getComputedStyle(undo).opacity).toBe('0.3');

  await act(async () => resolveDrawings(null));
  await waitFor(() =>
    expect(
      screen
        .getByRole('button', {
          name: ETranslations.market_drawing_tool_trend__title,
        })
        .hasAttribute('disabled'),
    ).toBe(false),
  );
  expect(
    getComputedStyle(
      screen.getByRole('button', {
        name: ETranslations.market_drawing_tool_trend__title,
      }),
    ).opacity,
  ).toBe('1');
});

it('shows its tools in a container elsewhere and keeps the properties and hints on the chart', async () => {
  // As the column a split view shows at the left of all charts.
  const column = document.createElement('div');
  document.body.append(column);
  render(
    <div data-testid="chart">
      <Toolbar coin="BTC" enabled toolsContainer={column} />
    </div>,
  );
  const tools = screen.getByTestId('chart-drawing-toolbar');
  expect(column.contains(tools)).toBe(true);
  const trend = within(tools).getByRole('button', { name: trendLabel });
  await waitFor(() => expect(trend.hasAttribute('disabled')).toBe(false));

  fireEvent.click(trend);

  const chart = screen.getByTestId('chart');
  expect(chart.contains(screen.getByTestId('chart-drawing-properties'))).toBe(
    true,
  );
  expect(chart.contains(screen.getByRole('status'))).toBe(true);
  expect(column.contains(screen.getByTestId('chart-drawing-properties'))).toBe(
    false,
  );
  column.remove();
});

it('leaves no tool or menu behind when its tools go off screen', async () => {
  const column = document.createElement('div');
  document.body.append(column);
  const { rerender } = render(
    <Toolbar coin="BTC" enabled toolsContainer={column} />,
  );
  const trend = screen.getByRole('button', { name: trendLabel });
  await waitFor(() => expect(trend.hasAttribute('disabled')).toBe(false));
  fireEvent.click(trend);
  expect(screen.getByTestId('chart-drawing-properties')).toBeTruthy();

  // Another chart of the split view is selected.
  rerender(<Toolbar coin="BTC" enabled toolsContainer={null} />);

  expect(screen.queryByTestId('chart-drawing-toolbar')).toBeNull();
  // Nothing shows the tool any more, and the press that selects the chart
  // again would start a drawing with it.
  expect(screen.queryByTestId('chart-drawing-properties')).toBeNull();

  rerender(<Toolbar coin="BTC" enabled toolsContainer={column} />);
  const [menuButton] = within(
    screen.getByTestId('chart-drawing-toolbar'),
  ).getAllByRole('button', { expanded: false });
  fireEvent.click(menuButton);
  expect(screen.queryAllByRole('menuitemradio').length).toBeGreaterThan(1);
  rerender(<Toolbar coin="BTC" enabled toolsContainer={null} />);
  rerender(<Toolbar coin="BTC" enabled toolsContainer={column} />);
  // A menu open when the tools went does not come back with them.
  expect(screen.queryAllByRole('menuitemradio')).toHaveLength(0);
  expect(screen.queryByTestId('chart-drawing-properties')).toBeNull();
  column.remove();
});

it('keeps menu keys with the toolbar that has focus and closes a menu that focus leaves', async () => {
  render(
    <>
      <Toolbar coin="BTC" enabled />
      <Toolbar coin="ETH" enabled />
    </>,
  );
  const [first, second] = screen.getAllByTestId('chart-drawing-toolbar');
  const [firstMenuButton] = within(first).getAllByRole('button', {
    expanded: false,
  });
  const [secondMenuButton] = within(second).getAllByRole('button', {
    expanded: false,
  });
  await waitFor(() => {
    expect(firstMenuButton.hasAttribute('disabled')).toBe(false);
    expect(secondMenuButton.hasAttribute('disabled')).toBe(false);
  });
  const items = (toolbar: HTMLElement) =>
    within(toolbar).queryAllByRole('menuitemradio');
  const press = (key: string) =>
    fireEvent.keyDown(document.activeElement ?? document.body, { key });

  // The first menu opens with the pointer, the second from the keyboard.
  fireEvent.click(firstMenuButton);
  act(() => secondMenuButton.focus());
  fireEvent.click(secondMenuButton);
  expect(items(first).length).toBeGreaterThan(1);
  expect(items(second).length).toBeGreaterThan(1);

  press('ArrowDown');
  expect(document.activeElement).toBe(items(second)[0]);
  press('ArrowDown');
  expect(document.activeElement).toBe(items(second)[1]);
  press('Home');
  expect(document.activeElement).toBe(items(second)[0]);

  act(() => firstMenuButton.focus());
  expect(items(second)).toHaveLength(0);
  press('ArrowDown');
  expect(document.activeElement).toBe(items(first)[0]);
});

// The properties of a drawing offer the line color, width and style the tool
// paints with; an icon by its stamp.
it.each<[IDrawingTool, IDrawingStyle['stamp'], [boolean, boolean, boolean]]>([
  ['trend', undefined, [true, true, true]],
  ['volumeProfile', undefined, [false, true, true]],
  ['measure', undefined, [false, true, true]],
  ['barsPattern', undefined, [false, false, true]],
  ['callout', undefined, [true, true, false]],
  ['note', undefined, [true, false, false]],
  ['arrowUp', undefined, [true, false, false]],
  ['text', undefined, [true, false, false]],
  ['emoji', undefined, [false, true, true]],
  ['emoji', 'heart', [true, false, false]],
  ['icon', undefined, [true, false, false]],
  ['icon', 'check', [true, true, true]],
])(
  'offers %s (stamp: %s) the line controls it paints with',
  async (tool, stamp, [color, width, dash]) => {
    render(<Toolbar coin="BTC" enabled tool={tool} stamp={stamp} />);
    const properties = await screen.findByTestId('chart-drawing-properties');
    const has = (label: ETranslations) =>
      within(properties).queryByLabelText(label) !== null;

    await waitFor(() =>
      expect([
        has(ETranslations.market_drawing_drawing_color__title),
        has(ETranslations.market_drawing_line_width__title),
        has(ETranslations.market_chart_settings__line_style),
      ]).toEqual([color, width, dash]),
    );
  },
);

// A style change reaches every drawing of a selection, so the bar offers what
// any of them paints with, whichever was selected last.
it.each([
  [['arrow'], [true, false, false]],
  [
    ['trend', 'arrow'],
    [true, true, true],
  ],
  [
    ['arrow', 'trend'],
    [true, true, true],
  ],
])(
  'offers the selection %s the line controls its drawings paint with',
  async (select, offered) => {
    const drawing = {
      color: '#2962FF',
      width: 2,
      dash: 'solid',
      locked: false,
      points: [
        { time: 1_700_000_600, price: 110 },
        { time: 1_700_001_200, price: 100 },
      ],
    };
    jest.mocked(appStorage.getItem).mockResolvedValue(
      JSON.stringify([
        { ...drawing, id: 'trend', tool: 'trend', width: 3, dash: 'dashed' },
        { ...drawing, id: 'arrow', tool: 'arrowUp' },
      ]),
    );
    render(<Toolbar coin="BTC" enabled select={select} />);
    const properties = await screen.findByTestId('chart-drawing-properties');
    const has = (label: ETranslations) =>
      within(properties).queryByLabelText(label) !== null;

    await waitFor(() =>
      expect([
        has(ETranslations.market_drawing_drawing_color__title),
        has(ETranslations.market_drawing_line_width__title),
        has(ETranslations.market_chart_settings__line_style),
      ]).toEqual(offered),
    );
    // The width and style shown are the trend line's, which paints with them.
    if (offered[1])
      expect(
        within(properties).getByLabelText<HTMLSelectElement>(
          ETranslations.market_drawing_line_width__title,
        ).value,
      ).toBe('3');
    if (offered[2])
      expect(
        within(properties).getByLabelText<HTMLSelectElement>(
          ETranslations.market_chart_settings__line_style,
        ).value,
      ).toBe('dashed');
  },
);

// A control of a mixed selection shows the value of a drawing that paints
// with it, so choosing another value changes that drawing, and choosing the
// value shown is no change.
it('changes a drawing through a control another drawing selected after it ignores', async () => {
  const drawing = {
    color: '#2962FF',
    width: 2,
    dash: 'solid',
    locked: false,
    points: [
      { time: 1_700_000_600, price: 110 },
      { time: 1_700_001_200, price: 100 },
    ],
  };
  jest.mocked(appStorage.getItem).mockResolvedValue(
    JSON.stringify([
      { ...drawing, id: 'trend', tool: 'trend', dash: 'dashed' },
      { ...drawing, id: 'text', tool: 'text', text: 'Note' },
      {
        ...drawing,
        id: 'highlighter',
        tool: 'highlighter',
        color: '#FFEB3B',
        width: 4,
      },
      { ...drawing, id: 'profile', tool: 'volumeProfile' },
      { ...drawing, id: 'arrow', tool: 'arrowUp' },
    ]),
  );
  const view = render(
    <Toolbar coin="BTC" enabled select={['trend', 'text']} />,
  );
  const properties = await screen.findByTestId('chart-drawing-properties');
  const lineStyle = await within(properties).findByLabelText<HTMLSelectElement>(
    ETranslations.market_chart_settings__line_style,
  );
  expect(lineStyle.value).toBe('dashed');

  fireEvent.change(lineStyle, { target: { value: 'solid' } });

  await waitFor(() => {
    const saved = JSON.parse(
      jest.mocked(appStorage.setItem).mock.calls.at(-1)?.[1] ?? '[]',
    ) as { id: string; dash: string }[];
    expect(saved.find((item) => item.id === 'trend')?.dash).toBe('solid');
  });
  view.unmount();

  // An arrow mark ignores the width, a volume profile the color.
  const shown = async (select: string[], label: ETranslations) => {
    const { unmount } = render(<Toolbar coin="BTC" enabled select={select} />);
    const bar = await screen.findByTestId('chart-drawing-properties');
    const control = await within(bar).findByLabelText<
      HTMLInputElement | HTMLSelectElement
    >(label);
    await waitFor(() => expect(control.value).not.toBe(''));
    const { value } = control;
    unmount();
    return value;
  };
  expect(
    await shown(
      ['highlighter', 'arrow'],
      ETranslations.market_drawing_line_width__title,
    ),
  ).toBe('4');
  expect(
    await shown(
      ['highlighter', 'profile'],
      ETranslations.market_drawing_drawing_color__title,
    ),
  ).toBe('#ffeb3b');
});
