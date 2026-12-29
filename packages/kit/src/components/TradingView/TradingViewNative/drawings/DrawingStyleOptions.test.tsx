/** @jest-environment jsdom */

import type { ReactNode } from 'react';

import { fireEvent, render, screen } from '@testing-library/react';

import { DrawingStyleOptions } from './DrawingStyleOptions';
import { getDrawingDefaultStyle } from './model';

import type { IDrawingStyle, IDrawingTool } from './model';

jest.mock('react-intl', () => ({
  useIntl: () => ({ formatMessage: ({ id }: { id: string }) => id }),
}));

const mockPickedColor = '#6747C7';

jest.mock('@onekeyhq/components', () => {
  const View = ({
    children,
    testID,
  }: {
    children?: ReactNode;
    testID?: string;
  }) => <div data-testid={testID}>{children}</div>;
  return {
    Button: View,
    Checkbox: () => null,
    Input: () => null,
    SizableText: View,
    XStack: View,
    YStack: View,
    ColorPicker: ({
      testID,
      colors,
      onChange,
    }: {
      testID: string;
      colors?: readonly string[];
      onChange: (color: string) => void;
    }) => (
      <button
        type="button"
        data-testid={testID}
        data-palette={colors ? 'custom' : 'default'}
        onClick={() => onChange(mockPickedColor)}
      >
        Color
      </button>
    ),
  };
});

function renderOptions(tool: IDrawingTool, style?: Partial<IDrawingStyle>) {
  const onChange = jest.fn();
  render(
    <DrawingStyleOptions
      tool={tool}
      style={{ ...getDrawingDefaultStyle(tool), ...style }}
      disabled={false}
      onChange={onChange}
    />,
  );
  return onChange;
}

// The picker's default palette holds hex colors. A saved drawing keeps hex
// colors only, so a list of theme tokens here would cost the drawing at the
// next load.
describe('DrawingStyleOptions colors', () => {
  it('picks a background color from the default palette', () => {
    const onChange = renderOptions('rectangle');
    const picker = screen.getByTestId('drawing-style-Background color');
    expect(picker.dataset.palette).toBe('default');

    fireEvent.click(picker);

    expect(onChange).toHaveBeenCalledWith({ fillColor: mockPickedColor });
  });

  it('picks a text color from the default palette', () => {
    const onChange = renderOptions('priceRange');
    const picker = screen.getByTestId('drawing-style-Text color');
    expect(picker.dataset.palette).toBe('default');

    fireEvent.click(picker);

    expect(onChange).toHaveBeenCalledWith({ textColor: mockPickedColor });
  });

  it('picks a Fibonacci level color from the default palette', () => {
    const onChange = renderOptions('fib');
    const picker = screen.getByTestId('drawing-style-Level 1 color');
    expect(picker.dataset.palette).toBe('default');

    fireEvent.click(picker);

    expect(onChange).toHaveBeenCalledTimes(1);
    const [{ levels }] = onChange.mock.calls[0] as [Partial<IDrawingStyle>];
    expect(levels?.[0]?.color).toBe(mockPickedColor);
  });
});
