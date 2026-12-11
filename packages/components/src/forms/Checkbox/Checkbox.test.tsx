/**
 * @jest-environment jsdom
 */
/* eslint-disable react-perf/jsx-no-new-object-as-prop, react-perf/jsx-no-new-function-as-prop */

import type { HTMLAttributes, ReactNode } from 'react';

import { Checkbox } from '.';

import { fireEvent, render, screen } from '@testing-library/react';

import platformEnv from '@onekeyhq/shared/src/platformEnv';

jest.mock('@onekeyhq/shared/src/platformEnv', () => ({
  __esModule: true,
  default: { isNative: false },
}));

jest.mock('@onekeyhq/components/src/shared/tamagui', () => ({
  withStaticProperties: (component: object, statics: object) =>
    Object.assign(component, statics),
}));

jest.mock('../../content', () => ({ Divider: () => null }));
jest.mock('../../layouts', () => ({ ListView: () => null }));
jest.mock('../../utils/getFontSize', () => ({ NATIVE_HIT_SLOP: 8 }));

jest.mock('../../primitives', () => {
  const Wrapper = ({ children }: { children?: ReactNode }) => (
    <div>{children}</div>
  );
  const XStack = ({
    children,
    testID,
    accessibilityRole,
    accessibilityState,
  }: {
    children?: ReactNode;
    testID?: string;
    accessibilityRole?: string;
    accessibilityState?: object;
  }) => (
    <div
      data-testid={testID}
      data-native-role={accessibilityRole}
      data-native-state={JSON.stringify(accessibilityState)}
    >
      {children}
    </div>
  );
  const YStack = ({
    children,
    bg,
    role,
    tabIndex,
    onKeyDown,
    'aria-checked': checked,
    'aria-disabled': disabled,
    'aria-label': label,
  }: HTMLAttributes<HTMLDivElement> & { bg?: string }) => {
    const squareProps = {
      role,
      tabIndex,
      onKeyDown,
      'aria-checked': checked,
      'aria-disabled': disabled,
      'aria-label': label,
    };
    return (
      <div data-testid={bg ? 'square' : undefined} {...squareProps}>
        {children}
      </div>
    );
  };
  return {
    Icon: () => null,
    Label: Wrapper,
    SizableText: Wrapper,
    XStack,
    YStack,
  };
});

describe('Checkbox', () => {
  beforeEach(() => {
    platformEnv.isNative = false;
  });

  it('is a checkbox named by its label that Space toggles, once and alone', () => {
    const onChange = jest.fn();
    const onRowKeyDown = jest.fn();
    render(
      // eslint-disable-next-line jsx-a11y/no-static-element-interactions
      <div onKeyDown={onRowKeyDown}>
        <Checkbox
          testID="proceed"
          value={false}
          label="Proceed"
          onChange={onChange}
        />
      </div>,
    );
    const box = screen.getByRole('checkbox', { name: 'Proceed' });
    expect(box.getAttribute('aria-checked')).toBe('false');
    expect(box.tabIndex).toBe(0);

    const isDefaultKept = fireEvent.keyDown(box, { key: ' ' });
    expect(isDefaultKept).toBe(false);
    fireEvent.keyDown(box, { key: ' ', repeat: true });
    expect(onChange).toHaveBeenCalledTimes(1);
    expect(onChange).toHaveBeenCalledWith(true);
    expect(onRowKeyDown).not.toHaveBeenCalled();

    fireEvent.keyDown(box, { key: 'Enter' });
    expect(onChange).toHaveBeenCalledTimes(1);
    expect(onRowKeyDown).toHaveBeenCalledTimes(1);
  });

  it.each([
    [true, 'true'],
    ['indeterminate', 'mixed'],
    [undefined, 'false'],
  ] as const)('says %s as %s', (value, said) => {
    render(
      <Checkbox
        testID="proceed"
        value={value}
        label="Proceed"
        onChange={jest.fn()}
      />,
    );
    expect(screen.getByRole('checkbox').getAttribute('aria-checked')).toBe(
      said,
    );
  });

  it.each([
    ['it only shows its row’s state', {}],
    [
      'its row takes every press',
      {
        onChange: jest.fn(),
        containerProps: { pointerEvents: 'none' as const },
      },
    ],
    [
      'the caller made the container the control',
      { onChange: jest.fn(), containerProps: { role: 'button' as const } },
    ],
  ])('is no control where %s', (_, props) => {
    render(<Checkbox testID="proceed" value label="Proceed" {...props} />);
    const square = screen.getByTestId('square');
    expect(square.getAttribute('role')).toBeNull();
    expect(square.getAttribute('tabindex')).toBeNull();
  });

  it('leaves the Tab order when disabled, unless pressing it answers', () => {
    const onChange = jest.fn();
    const onChangeForDisabled = jest.fn();
    const { rerender } = render(
      <Checkbox
        testID="proceed"
        value={false}
        label="Proceed"
        disabled
        onChange={onChange}
      />,
    );
    expect(screen.getByRole('checkbox').tabIndex).toBe(-1);
    expect(screen.getByRole('checkbox').getAttribute('aria-disabled')).toBe(
      'true',
    );

    rerender(
      <Checkbox
        testID="proceed"
        value={false}
        label="Proceed"
        disabled
        onChange={onChange}
        onChangeForDisabled={onChangeForDisabled}
      />,
    );
    expect(screen.getByRole('checkbox').tabIndex).toBe(0);
    fireEvent.keyDown(screen.getByRole('checkbox'), { key: ' ' });
    expect(onChange).not.toHaveBeenCalled();
    expect(onChangeForDisabled).toHaveBeenCalledWith(true);
  });

  it('is one element on native, the label with it', () => {
    platformEnv.isNative = true;
    render(
      <Checkbox testID="proceed" value label="Proceed" onChange={jest.fn()} />,
    );
    const container = screen.getByTestId('proceed');
    expect(container.getAttribute('data-native-role')).toBe('checkbox');
    expect(container.getAttribute('data-native-state')).toBe(
      JSON.stringify({ checked: true }),
    );
    expect(screen.getByTestId('square').getAttribute('role')).toBeNull();
  });

  it('keeps a disabled box pressable on native, so it still answers onChangeForDisabled', () => {
    platformEnv.isNative = true;
    const onChangeForDisabled = jest.fn();
    render(
      <Checkbox
        testID="proceed"
        value={false}
        disabled
        onChange={jest.fn()}
        onChangeForDisabled={onChangeForDisabled}
      />,
    );
    // Tamagui takes a `disabled` accessibility state as the element's own and drops its press.
    expect(
      screen.getByTestId('proceed').getAttribute('data-native-state'),
    ).toBe(JSON.stringify({ checked: false }));
  });
});
