import { fireEvent, render } from '@testing-library/react-native';
import { makeMutable } from 'react-native-reanimated';

import { ScrollView } from '@onekeyhq/components';

import { SimpleMarketCategories } from './SimpleMarketCategories';

jest.mock('react-native', () => ({
  StyleSheet: jest.requireActual(
    'react-native-web/dist/cjs/exports/StyleSheet',
  ),
}));

jest.mock('react-native-reanimated', () => ({
  __esModule: true,
  default: {
    createAnimatedComponent: (component: unknown) => component,
    View: 'View',
    Text: 'Text',
  },
  makeMutable: (value: number) => ({ value }),
  useSharedValue: (value: string[]) => {
    const { useRef } = jest.requireActual<typeof import('react')>('react');
    return useRef({ value }).current;
  },
  interpolateColor: (value: number, range: number[], colors: string[]) =>
    value === range[1] ? colors[1] : colors[0],
  useDerivedValue: (read: () => number) => ({
    get value() {
      return read();
    },
  }),
  useAnimatedStyle: (style: () => object) => style(),
}));

jest.mock('@onekeyhq/components', () => ({
  ScrollView: 'ScrollView',
  XStack: 'View',
  SizableText: 'Text',
  Skeleton: 'View',
  ButtonFrame: 'View',
  Icon: () => null,
  getSharedButtonStyles: () => ({ sharedFrameStyles: {} }),
  useTheme: () => ({
    bgStrong: { val: 'inactive' },
    bgPrimary: { val: 'active' },
    text: {},
    textInverse: {},
  }),
}));
const mockCategoryClick = jest.fn<void, [unknown]>();
jest.mock('@onekeyhq/shared/src/logger/logger', () => ({
  defaultLogger: {
    perp: {
      common: {
        perpSimpleMarketCategoryClick: (params: unknown) =>
          mockCategoryClick(params),
      },
    },
    ui: { button: { click: jest.fn() } },
  },
}));

it('keeps a newly inserted Hot tab inactive while progress still points at the old All index', () => {
  const indexDecimal = makeMutable(1);
  const categories = (ids: string[]) => (
    <SimpleMarketCategories
      tabs={ids.map((tabId) => ({ tabId, name: tabId }))}
      selectedId="perps"
      onSelect={jest.fn()}
      indexDecimal={indexDecimal}
    />
  );
  const view = render(categories(['favorites', 'perps']));
  view.rerender(categories(['favorites', 'hot', 'newlist', 'perps']));
  expect(view.getByTestId('perps-simple-category-hot')).toHaveStyle({
    backgroundColor: 'inactive',
  });
  expect(view.getByTestId('perps-simple-category-perps')).toHaveStyle({
    backgroundColor: 'active',
  });
});

it('tracks the swiping page IDs after a tab insertion until the pager reorders', () => {
  const indexDecimal = makeMutable(0);
  const original = ['favorites', 'perps'];
  const updated = ['favorites', 'hot', 'perps'];
  const categories = (ids: string[], progressPageIds: string[]) => (
    <SimpleMarketCategories
      tabs={ids.map((tabId) => ({ tabId, name: tabId }))}
      selectedId="favorites"
      onSelect={jest.fn()}
      indexDecimal={indexDecimal}
      progressPageIds={progressPageIds}
    />
  );
  const view = render(categories(original, original));
  view.rerender(categories(updated, original));
  indexDecimal.value = 1;
  view.rerender(categories(updated, original));
  expect(view.getByTestId('perps-simple-category-hot')).toHaveStyle({
    backgroundColor: 'inactive',
  });
  expect(view.getByTestId('perps-simple-category-perps')).toHaveStyle({
    backgroundColor: 'active',
  });
  indexDecimal.value = 2;
  view.rerender(categories(updated, updated));
  // Re-read the animated style after the effect publishes the new slots.
  view.rerender(categories(updated, updated));
  expect(view.getByTestId('perps-simple-category-perps')).toHaveStyle({
    backgroundColor: 'active',
  });
});

it.each(['tap', 'swipe'])(
  'keeps favorites visible through late layout and resumes centering on %s',
  (interaction) => {
    const scrollTo = jest.fn();
    const onSelect = jest.fn();
    const indexDecimal = makeMutable(1);
    const categories = (
      ids: string[],
      selectedId = 'perps',
      isLoading = false,
    ) => (
      <SimpleMarketCategories
        isLoading={isLoading}
        tabs={ids.map((tabId) => ({ tabId, name: tabId }))}
        selectedId={selectedId}
        onSelect={onSelect}
        indexDecimal={indexDecimal}
      />
    );
    const view = render(categories(['favorites', 'perps'], 'perps', true), {
      createNodeMock: () => ({ scrollTo }),
    });
    expect(view.getByTestId('perps-simple-categories-loading')).toBeTruthy();
    const layout = (x: number, width: number) => ({
      nativeEvent: { layout: { x, y: 0, width, height: 32 } },
    });
    const tab = (id: string) => view.getByTestId(`perps-simple-category-${id}`);
    fireEvent(view.UNSAFE_getByType(ScrollView), 'layout', layout(0, 320));
    fireEvent(tab('perps'), 'layout', layout(60, 64));
    const ids = ['favorites', 'hot', 'newlist', 'perps', 'stocks'];
    view.rerender(categories(ids));
    expect(view.queryByTestId('perps-simple-categories-loading')).toBeNull();
    fireEvent(tab('perps'), 'layout', layout(236, 64));
    fireEvent(tab('stocks'), 'layout', layout(312, 64));
    expect(scrollTo).not.toHaveBeenCalled();

    if (interaction === 'tap') {
      fireEvent.press(tab('perps'), { stopPropagation: jest.fn() });
      expect(onSelect).toHaveBeenCalledWith('perps');
      expect(mockCategoryClick).toHaveBeenCalledWith({
        tradingUiMode: 'simple',
        tab: 'perps',
        previousTab: 'perps',
      });
    } else {
      view.rerender(categories(ids, 'stocks'));
      expect(scrollTo).toHaveBeenLastCalledWith({ x: 184, animated: false });
      view.rerender(categories(ids, 'perps'));
    }
    expect(scrollTo).toHaveBeenLastCalledWith({ x: 108, animated: false });
  },
);
