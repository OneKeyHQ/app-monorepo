/** @jest-environment jsdom */

import type { ReactNode } from 'react';

import { act, render } from '@testing-library/react';

import { PerpScrollableTabBar } from './PerpScrollableTabBar.web';

type IScrollViewProps = {
  onLayout: (event: { nativeEvent: { layout: { width: number } } }) => void;
  onContentSizeChange: (width: number) => void;
  onScroll: (event: { nativeEvent: { contentOffset: { x: number } } }) => void;
};

const mockScrollView = jest.fn<null, [IScrollViewProps]>(() => null);
const mockIconButton = jest.fn<null, [Record<string, unknown>]>(() => null);

jest.mock('react-intl', () => ({
  useIntl: () => ({ formatMessage: ({ id }: { id: string }) => id }),
}));

jest.mock('@onekeyhq/components', () => ({
  IconButton: (props: Record<string, unknown>) => mockIconButton(props),
  ScrollView: (props: IScrollViewProps) => mockScrollView(props),
  Stack: ({ children }: { children?: ReactNode }) => children,
}));

describe('Web PerpScrollableTabBar', () => {
  // `Icon` ignores a numeric `size` and draws 24px; the arrows are 14px.
  it('draws the scroll arrows at 14px', () => {
    render(<PerpScrollableTabBar testID="tabs" horizontal />);
    const scrollView = mockScrollView.mock.calls[0][0];
    act(() => {
      scrollView.onLayout({ nativeEvent: { layout: { width: 200 } } });
      scrollView.onContentSizeChange(600);
    });
    act(() => {
      mockScrollView.mock.calls.at(-1)?.[0].onScroll({
        nativeEvent: { contentOffset: { x: 100 } },
      });
    });

    // Scrolled to the middle, the last render draws both arrows.
    const arrows = mockIconButton.mock.calls.slice(-2).map(([props]) => props);
    expect(arrows.map(({ testID }) => testID)).toEqual([
      'tabs-left',
      'tabs-right',
    ]);
    for (const props of arrows) {
      expect(props.iconSize).toBe('$3.5');
    }
  });
});
