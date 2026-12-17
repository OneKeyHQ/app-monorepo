/** @jest-environment jsdom */

import { createElement } from 'react';
import type { ReactElement, ReactNode } from 'react';

import { ColorPicker, DEFAULT_COLOR_PICKER_COLORS } from '.';

import { fireEvent, render, screen } from '@testing-library/react';

const mockClosePopover = () => undefined;
const handleChange = () => undefined;

// A desktop window, where the picker opens as a popover.
jest.mock('react-native', () => ({
  ...jest.requireActual<typeof import('react-native')>('react-native'),
  useWindowDimensions: () => ({ width: 1280, height: 800 }),
}));

jest.mock('../../hooks', () => ({
  useMedia: () => ({ md: false }),
}));

jest.mock('../../actions', () => ({
  // Like the real Popover: a function is mounted as a component of its own,
  // an element is rendered as it is.
  Popover: ({
    open,
    renderTrigger,
    renderContent,
  }: {
    open: boolean;
    renderTrigger: ReactNode;
    renderContent:
      | ReactElement
      | ((props: { closePopover: () => void }) => ReactElement);
  }) => {
    let content: ReactNode = null;
    if (open) {
      content =
        typeof renderContent === 'function'
          ? createElement(renderContent, { closePopover: mockClosePopover })
          : renderContent;
    }
    return (
      <div>
        {renderTrigger}
        {content}
      </div>
    );
  },
  Trigger: ({ children }: { children: ReactNode }) => <div>{children}</div>,
}));

jest.mock('../../composite/Dialog', () => ({
  DialogContainer: () => null,
}));

jest.mock('../../primitives', () => {
  const View = ({
    children,
    testID,
    onPress,
  }: {
    children?: ReactNode;
    testID?: string;
    onPress?: () => void;
  }) =>
    onPress ? (
      <button type="button" data-testid={testID} onClick={onPress}>
        {children}
      </button>
    ) : (
      <div data-testid={testID}>{children}</div>
    );
  return { Stack: View, XStack: View, YStack: View };
});

const RED = '#E5484D';
const RED_SWATCH = `picker-palette-${RED}`;

describe('ColorPicker popover palette', () => {
  // A host can re-render between the press and the release of a swatch, e.g.
  // a chart that tracks pressed pointers. A remounted palette loses that pick.
  it('keeps the palette mounted when the host re-renders', () => {
    const view = render(
      <ColorPicker testID="picker" open onChange={handleChange} />,
    );
    const swatch = screen.getByTestId(RED_SWATCH);

    view.rerender(<ColorPicker testID="picker" open onChange={handleChange} />);

    expect(screen.getByTestId(RED_SWATCH)).toBe(swatch);
  });

  it('reports a picked color and closes', () => {
    const onChange = jest.fn();
    const onOpenChange = jest.fn();
    render(
      <ColorPicker
        testID="picker"
        open
        onChange={onChange}
        onOpenChange={onOpenChange}
      />,
    );

    fireEvent.click(screen.getByTestId(RED_SWATCH));

    expect(onChange).toHaveBeenCalledWith(RED);
    expect(onOpenChange).toHaveBeenCalledWith(false);
  });

  it('stays open after a pick when closeOnSelect is off', () => {
    const onOpenChange = jest.fn();
    render(
      <ColorPicker
        testID="picker"
        open
        closeOnSelect={false}
        onOpenChange={onOpenChange}
      />,
    );

    fireEvent.click(screen.getByTestId(RED_SWATCH));

    expect(onOpenChange).not.toHaveBeenCalled();
  });

  // Hosts store a picked value as it is; saved chart drawings accept this
  // form only.
  it('offers six-digit hex colors by default', () => {
    expect(
      DEFAULT_COLOR_PICKER_COLORS.filter(
        (color) => !/^#[\da-f]{6}$/i.test(color),
      ),
    ).toEqual([]);
  });
});
