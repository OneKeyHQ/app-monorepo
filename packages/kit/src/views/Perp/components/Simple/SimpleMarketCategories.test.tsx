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
  useAnimatedStyle: () => ({}),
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
    bgStrong: {},
    bgPrimary: {},
    text: {},
    textInverse: {},
  }),
}));
jest.mock('@onekeyhq/shared/src/logger/logger', () => ({
  defaultLogger: { ui: { button: { click: jest.fn() } } },
}));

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
    } else {
      view.rerender(categories(ids, 'stocks'));
      expect(scrollTo).toHaveBeenLastCalledWith({ x: 184, animated: false });
      view.rerender(categories(ids, 'perps'));
    }
    expect(scrollTo).toHaveBeenLastCalledWith({ x: 108, animated: false });
  },
);
