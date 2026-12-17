/** @jest-environment jsdom */
/* oxlint-disable jsx-a11y/no-static-element-interactions, jsx-a11y/click-events-have-key-events */

import type { ReactNode } from 'react';

import { SegmentControl } from '.';

import { fireEvent, render, screen } from '@testing-library/react';

import { OneKeyLocalError } from '@onekeyhq/shared/src/errors';

type IMockLayout = { x: number; y: number; width: number; height: number };

// Set to have every box report this layout once it mounts.
let mockLayout: IMockLayout | undefined;

jest.mock('react-native-reanimated', () => ({ useReducedMotion: () => false }));
jest.mock('@onekeyhq/shared/src/platformEnv', () => ({
  __esModule: true,
  default: { isRuntimeBrowser: true, isNative: false },
}));
jest.mock('../../primitives', () => {
  const React = jest.requireActual<typeof import('react')>('react');
  const Box = React.forwardRef(function MockBox(
    {
      children,
      onPress,
      onLayout,
      testID,
      role,
      h,
      px,
      py,
      minWidth,
      minHeight,
      hitSlop,
      flexGrow,
      width,
      height,
      position,
      y,
      top,
      bottom,
      bg,
      accessible,
      accessibilityRole,
      accessibilityState,
      accessibilityLabel,
      'aria-label': ariaLabel,
      'aria-pressed': pressed,
    }: {
      children?: ReactNode;
      onPress?: () => void;
      onLayout?: (event: { nativeEvent: { layout: IMockLayout } }) => void;
      testID?: string;
      role?: 'button';
      h?: number;
      px?: string;
      py?: string;
      minWidth?: number;
      minHeight?: number;
      hitSlop?: { top?: number; bottom?: number };
      flexGrow?: number;
      width?: number | string;
      height?: number;
      position?: string;
      y?: number;
      top?: number;
      bottom?: number;
      bg?: string;
      accessible?: boolean;
      accessibilityRole?: string;
      accessibilityState?: { selected?: boolean; disabled?: boolean };
      accessibilityLabel?: string;
      'aria-label'?: string;
      'aria-pressed'?: boolean;
    },
    ref: React.ForwardedRef<HTMLDivElement>,
  ) {
    React.useEffect(() => {
      if (mockLayout) onLayout?.({ nativeEvent: { layout: mockLayout } });
    }, [onLayout]);
    return (
      <div
        ref={ref}
        data-testid={testID}
        role={role}
        aria-label={ariaLabel}
        aria-pressed={pressed}
        data-h={h}
        data-px={px}
        data-py={py}
        data-min-width={minWidth}
        data-min-height={minHeight}
        data-hit-slop={hitSlop ? JSON.stringify(hitSlop) : undefined}
        data-native-label={accessibilityLabel}
        data-accessible={
          accessible === undefined ? undefined : String(accessible)
        }
        data-a11y-role={accessibilityRole}
        data-a11y-state={
          accessibilityState ? JSON.stringify(accessibilityState) : undefined
        }
        data-flex-grow={flexGrow}
        data-width={width}
        data-height={height}
        data-position={position}
        data-y={y}
        data-top={top}
        data-bottom={bottom}
        data-bg={bg}
        onClick={onPress}
      >
        {children}
      </div>
    );
  });
  return { XStack: Box, YStack: Box, SizableText: Box };
});

const platform = jest.requireMock<{
  default: { isRuntimeBrowser: boolean; isNative: boolean };
}>('@onekeyhq/shared/src/platformEnv').default;

const options = [
  { label: 'Week', value: 'w', testID: 'seg-w' },
  { label: 'Month', value: 'm', testID: 'seg-m' },
];
const labelledOptions = [
  { ...options[0], accessibilityLabel: 'Weekly' },
  options[1],
];
const markOptions = [
  { label: 'Week', value: 'w', testID: 'seg-w' },
  {
    label: <span>icon</span>,
    value: 'm',
    testID: 'seg-m',
    accessibilityLabel: 'Month',
    itemStyleProps: { flexGrow: 0, width: 40 },
  },
];

const disabledYear = {
  label: 'Year',
  value: 'y',
  testID: 'seg-y',
  disabled: true,
};
const markOptionsWithYear = [...markOptions, disabledYear];
const labelledOptionsWithYear = [...labelledOptions, disabledYear];

function getTrack() {
  const track = screen.getByTestId('seg-w').parentElement;
  if (!track) {
    throw new OneKeyLocalError('Expected the segment inside its track');
  }
  return track;
}

function getThumb() {
  return (
    Array.from(getTrack().children).find(
      (child) => child.getAttribute('data-position') === 'absolute',
    ) ?? null
  );
}

afterEach(() => {
  platform.isNative = false;
  platform.isRuntimeBrowser = true;
  mockLayout = undefined;
});

it('keeps the 32 px track and the segment geometry by default', () => {
  mockLayout = { x: 2, y: 2, width: 60, height: 28 };
  render(<SegmentControl options={options} value="w" onChange={jest.fn()} />);
  const track = getTrack();
  expect(track.getAttribute('data-h')).toBe('32');
  expect(track.getAttribute('data-px')).toBe('$0.5');
  expect(track.getAttribute('data-py')).toBe('$0.5');
  const segment = screen.getByTestId('seg-w');
  expect(segment.getAttribute('data-min-width')).toBeNull();
  expect(segment.getAttribute('data-min-height')).toBeNull();
  expect(segment.getAttribute('data-hit-slop')).toBeNull();
  expect(segment.getAttribute('aria-label')).toBeNull();
  // The thumb covers the measured segment
  expect(getThumb()?.getAttribute('data-y')).toBe('2');
  expect(getThumb()?.getAttribute('data-height')).toBe('28');
});

it('lets large segments take the whole 44 px track and insets the thumb instead', () => {
  mockLayout = { x: 2, y: 0, width: 48, height: 44 };
  render(
    <SegmentControl
      size="large"
      options={options}
      value="w"
      onChange={jest.fn()}
    />,
  );
  const track = getTrack();
  expect(track.getAttribute('data-h')).toBe('44');
  expect(track.getAttribute('data-px')).toBe('$0.5');
  expect(track.getAttribute('data-py')).toBeNull();
  const segment = screen.getByTestId('seg-m');
  expect(segment.getAttribute('data-min-width')).toBe('48');
  expect(segment.getAttribute('data-min-height')).toBe('44');
  expect(segment.getAttribute('data-hit-slop')).toBeNull();
  expect(getThumb()?.getAttribute('data-y')).toBe('2');
  expect(getThumb()?.getAttribute('data-height')).toBe('40');
});

it('draws the inset selection inside a large segment until the thumb is measured', () => {
  render(
    <SegmentControl
      size="large"
      options={options}
      value="w"
      onChange={jest.fn()}
    />,
  );
  expect(getThumb()).toBeNull();
  const picked = screen.getByTestId('seg-w');
  // The 44 px segment itself stays clear; a child 2 px in from top and bottom
  // carries the selection
  expect(picked.getAttribute('data-bg')).toBeNull();
  const inset = picked.querySelector('[data-position="absolute"]');
  expect(inset?.getAttribute('data-top')).toBe('2');
  expect(inset?.getAttribute('data-bottom')).toBe('2');
  expect(inset?.getAttribute('data-bg')).toBe('$bgSegmentThumb');
  expect(
    screen.getByTestId('seg-m').querySelector('[data-position="absolute"]'),
  ).toBeNull();
});

it('fills a flat large track without an inset', () => {
  platform.isNative = true;
  mockLayout = { x: 0, y: 0, width: 60, height: 44 };
  render(
    <SegmentControl
      size="large"
      activeBackgroundColor="$bgActive"
      options={options}
      value="w"
      onChange={jest.fn()}
    />,
  );
  const segment = screen.getByTestId('seg-w');
  expect(segment.getAttribute('data-min-height')).toBe('44');
  expect(segment.getAttribute('data-hit-slop')).toBeNull();
  expect(getTrack().getAttribute('data-py')).toBeNull();
  expect(getThumb()?.getAttribute('data-y')).toBe('0');
  expect(getThumb()?.getAttribute('data-height')).toBe('44');
});

it('names icon-only segments and applies per-option styles last', () => {
  const onChange = jest.fn();
  render(
    <SegmentControl
      fullWidth
      exposePressedState
      options={markOptions}
      value="w"
      onChange={onChange}
    />,
  );
  const mark = screen.getByRole('button', { name: 'Month' });
  expect(mark.getAttribute('data-flex-grow')).toBe('0');
  expect(mark.getAttribute('data-width')).toBe('40');
  expect(mark.getAttribute('data-accessible')).toBeNull();
  expect(screen.getByTestId('seg-w').getAttribute('data-flex-grow')).toBe('1');
  fireEvent.click(mark);
  expect(onChange).toHaveBeenCalledWith('m');
});

it('makes named segments VoiceOver buttons that say which one is picked on native', () => {
  platform.isNative = true;
  platform.isRuntimeBrowser = false;
  render(
    <SegmentControl
      size="large"
      options={markOptionsWithYear}
      value="m"
      onChange={jest.fn()}
    />,
  );
  const mark = screen.getByTestId('seg-m');
  expect(mark.getAttribute('data-accessible')).toBe('true');
  expect(mark.getAttribute('data-a11y-role')).toBe('button');
  expect(mark.getAttribute('data-native-label')).toBe('Month');
  expect(JSON.parse(mark.getAttribute('data-a11y-state') ?? '{}')).toEqual({
    selected: true,
    disabled: false,
  });
  expect(mark.getAttribute('aria-label')).toBeNull();
  // A text segment nobody named keeps its old tree
  const week = screen.getByTestId('seg-w');
  expect(week.getAttribute('data-accessible')).toBeNull();
  expect(week.getAttribute('data-a11y-state')).toBeNull();
});

it('exposes the pressed state through the native accessibility state', () => {
  platform.isNative = true;
  platform.isRuntimeBrowser = false;
  render(
    <SegmentControl
      exposePressedState
      options={labelledOptionsWithYear}
      value="w"
      onChange={jest.fn()}
    />,
  );
  const week = screen.getByTestId('seg-w');
  expect(week.getAttribute('data-native-label')).toBe('Weekly');
  expect(JSON.parse(week.getAttribute('data-a11y-state') ?? '{}')).toEqual({
    selected: true,
    disabled: false,
  });
  // aria-pressed and role are web attributes
  expect(week.getAttribute('role')).toBeNull();
  expect(week.getAttribute('aria-pressed')).toBeNull();
  const month = screen.getByTestId('seg-m');
  expect(month.getAttribute('data-accessible')).toBe('true');
  expect(JSON.parse(month.getAttribute('data-a11y-state') ?? '{}')).toEqual({
    selected: false,
    disabled: false,
  });
  expect(
    JSON.parse(
      screen.getByTestId('seg-y').getAttribute('data-a11y-state') ?? '{}',
    ),
  ).toEqual({ selected: false, disabled: true });
});
