/**
 * @jest-environment jsdom
 */

import type { ReactNode, Ref } from 'react';

import { act, fireEvent, render, screen } from '@testing-library/react';

import { EdgeArrowScrollView } from './EdgeArrowScrollView';

type IMockScrollViewProps = {
  children?: ReactNode;
  testID?: string;
  onLayout: (event: { nativeEvent: { layout: { width: number } } }) => void;
  onContentSizeChange: (width: number, height: number) => void;
  onScroll: (event: { nativeEvent: { contentOffset: { x: number } } }) => void;
};

const mockScrollTo = jest.fn();
let mockScrollableNode: HTMLElement | null = null;
// react-native-web's ref is the scroll node itself; the default double hands
// back only the methods the component calls.
let mockRefIsScrollNode = false;
let mockScrollViewProps: IMockScrollViewProps | undefined;

jest.mock('react-intl', () => ({
  useIntl: () => ({ formatMessage: ({ id }: { id: string }) => id }),
}));

jest.mock('@onekeyhq/components', () => {
  const { forwardRef, useImperativeHandle } =
    jest.requireActual<typeof import('react')>('react');
  return {
    IconButton: ({
      accessibilityLabel,
      onPress,
      testID,
    }: {
      accessibilityLabel?: string;
      onPress?: () => void;
      testID?: string;
    }) => (
      <button
        aria-label={accessibilityLabel}
        data-testid={testID}
        onClick={onPress}
        type="button"
      />
    ),
    ScrollView: forwardRef((props: IMockScrollViewProps, ref) => {
      mockScrollViewProps = props;
      useImperativeHandle(ref, () =>
        mockRefIsScrollNode
          ? mockScrollableNode
          : {
              getScrollableNode: () => mockScrollableNode,
              scrollTo: mockScrollTo,
            },
      );
      return <div data-testid={props.testID}>{props.children}</div>;
    }),
    Stack: ({
      children,
      ref,
    }: {
      children?: ReactNode;
      ref?: Ref<HTMLDivElement>;
    }) => <div ref={ref}>{children}</div>,
  };
});

function createScrollNode({
  clientWidth,
  scrollWidth,
}: {
  clientWidth: number;
  scrollWidth: number;
}) {
  const node = document.createElement('div');
  Object.defineProperties(node, {
    clientWidth: { value: clientWidth },
    scrollWidth: { value: scrollWidth },
  });
  return node;
}

function measure({
  viewportWidth,
  contentWidth,
}: {
  viewportWidth?: number;
  contentWidth?: number;
}) {
  act(() => {
    if (viewportWidth !== undefined) {
      mockScrollViewProps?.onLayout({
        nativeEvent: { layout: { width: viewportWidth } },
      });
    }
    if (contentWidth !== undefined) {
      mockScrollViewProps?.onContentSizeChange(contentWidth, 30);
    }
  });
}

function scrollTo(x: number) {
  act(() => {
    mockScrollViewProps?.onScroll({ nativeEvent: { contentOffset: { x } } });
  });
}

function getArrows() {
  return {
    left: screen.queryByTestId('bar-left'),
    right: screen.queryByTestId('bar-right'),
  };
}

describe('EdgeArrowScrollView on web', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockScrollableNode = null;
    mockRefIsScrollNode = false;
    mockScrollViewProps = undefined;
  });

  it('shows the right arrow only once the content overflows', () => {
    render(<EdgeArrowScrollView testID="bar" horizontal />);
    expect(getArrows()).toEqual({ left: null, right: null });

    measure({ viewportWidth: 300, contentWidth: 300 });
    expect(getArrows()).toEqual({ left: null, right: null });

    measure({ contentWidth: 500 });
    expect(getArrows().left).toBeNull();
    expect(getArrows().right).not.toBeNull();
  });

  it('hides the right arrow within a pixel of the end', () => {
    render(<EdgeArrowScrollView testID="bar" horizontal />);
    measure({ viewportWidth: 300, contentWidth: 500 });

    scrollTo(100);
    expect(getArrows().left).not.toBeNull();
    expect(getArrows().right).not.toBeNull();

    scrollTo(198);
    expect(getArrows().right).not.toBeNull();

    scrollTo(199);
    expect(getArrows().left).not.toBeNull();
    expect(getArrows().right).toBeNull();

    scrollTo(0);
    expect(getArrows().left).toBeNull();
    expect(getArrows().right).not.toBeNull();
  });

  it('updates the arrows when the viewport or the content resizes', () => {
    render(<EdgeArrowScrollView testID="bar" horizontal />);
    measure({ viewportWidth: 300, contentWidth: 500 });
    scrollTo(200);
    expect(getArrows().right).toBeNull();

    // A wider viewport leaves less to scroll; the browser clamps the offset.
    measure({ viewportWidth: 600 });
    expect(getArrows()).toEqual({ left: null, right: null });

    measure({ viewportWidth: 400 });
    expect(getArrows().right).not.toBeNull();

    measure({ contentWidth: 380 });
    expect(getArrows()).toEqual({ left: null, right: null });
  });

  it('hands keyboard focus to the other arrow when the focused one hides', () => {
    render(<EdgeArrowScrollView testID="bar" horizontal />);
    measure({ viewportWidth: 300, contentWidth: 500 });
    scrollTo(100);

    act(() => {
      screen.getByTestId('bar-right').focus();
    });
    scrollTo(200);
    expect(getArrows().right).toBeNull();
    expect(document.activeElement).toBe(screen.getByTestId('bar-left'));

    scrollTo(0);
    expect(getArrows().left).toBeNull();
    expect(document.activeElement).toBe(screen.getByTestId('bar-right'));
  });

  it('leaves focus that is not on a hiding arrow where it is', () => {
    render(
      <>
        <button data-testid="outside" type="button">
          Outside
        </button>
        <EdgeArrowScrollView testID="bar" horizontal />
      </>,
    );
    measure({ viewportWidth: 300, contentWidth: 500 });
    scrollTo(100);

    act(() => {
      screen.getByTestId('outside').focus();
    });
    scrollTo(200);
    expect(document.activeElement).toBe(screen.getByTestId('outside'));
  });

  it('scrolls one step towards the pressed arrow without passing an end', () => {
    render(<EdgeArrowScrollView testID="bar" horizontal />);
    measure({ viewportWidth: 300, contentWidth: 1000 });

    fireEvent.click(screen.getByTestId('bar-right'));
    expect(mockScrollTo).toHaveBeenLastCalledWith({ x: 220, animated: true });

    scrollTo(600);
    fireEvent.click(screen.getByTestId('bar-right'));
    expect(mockScrollTo).toHaveBeenLastCalledWith({ x: 700, animated: true });

    fireEvent.click(screen.getByTestId('bar-left'));
    expect(mockScrollTo).toHaveBeenLastCalledWith({ x: 380, animated: true });

    scrollTo(100);
    fireEvent.click(screen.getByTestId('bar-left'));
    expect(mockScrollTo).toHaveBeenLastCalledWith({ x: 0, animated: true });
  });

  it('labels the arrows with the existing back and next copy', () => {
    render(<EdgeArrowScrollView testID="bar" horizontal />);
    measure({ viewportWidth: 300, contentWidth: 500 });
    scrollTo(100);

    expect(screen.getByTestId('bar-left').getAttribute('aria-label')).toBe(
      'global.back',
    );
    expect(screen.getByTestId('bar-right').getAttribute('aria-label')).toBe(
      'global.next',
    );
  });

  it('shows the arrow on mount when the content already overflows', () => {
    mockScrollableNode = createScrollNode({
      clientWidth: 300,
      scrollWidth: 500,
    });

    render(<EdgeArrowScrollView testID="bar" horizontal />);

    // No layout event has arrived yet: the mount measured the scroll node.
    expect(getArrows().left).toBeNull();
    expect(getArrows().right).not.toBeNull();
  });

  it('shows no arrow on mount when the content fits', () => {
    mockScrollableNode = createScrollNode({
      clientWidth: 300,
      scrollWidth: 300,
    });

    render(<EdgeArrowScrollView testID="bar" horizontal />);

    expect(getArrows()).toEqual({ left: null, right: null });
  });

  it('measures on mount a ref that is the scroll node itself', () => {
    mockRefIsScrollNode = true;
    mockScrollableNode = createScrollNode({
      clientWidth: 300,
      scrollWidth: 500,
    });

    render(<EdgeArrowScrollView testID="bar" horizontal />);

    expect(getArrows().left).toBeNull();
    expect(getArrows().right).not.toBeNull();
  });
});
