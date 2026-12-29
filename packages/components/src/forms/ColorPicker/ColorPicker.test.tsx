/** @jest-environment jsdom */

import type { ReactNode } from 'react';

import { ColorPicker, DEFAULT_COLOR_PICKER_COLORS } from '.';

import { render, screen } from '@testing-library/react';

const mockMedia = { current: { md: true } };
const mockWindow = { current: { width: 390, height: 844 } };
// How the dialog presents itself: a sheet, or a centered card.
const mockSheet = { current: true };
const mockSheetLayout = { isSheet: true, bodyHeight: 0 };

jest.mock('react-native', () => ({
  useWindowDimensions: () => mockWindow.current,
}));

jest.mock('../../hooks', () => ({
  useMedia: () => mockMedia.current,
}));

jest.mock('../../actions', () => ({
  Popover: ({ renderTrigger }: { renderTrigger: ReactNode }) => (
    <div data-testid="popover">{renderTrigger}</div>
  ),
  Trigger: ({ children }: { children: ReactNode }) => <div>{children}</div>,
}));

// Like the real dialog, a sheet tells its content through the presentation
// context; a centered card leaves the default.
jest.mock('../../composite/Dialog', () => {
  const { DialogSheetPresentationContext } = jest.requireActual<
    typeof import('../../composite/Dialog/context')
  >('../../composite/Dialog/context');
  return {
    DialogContainer: ({
      open,
      renderContent,
    }: {
      open: boolean;
      renderContent: ReactNode;
    }) => {
      if (!open) return null;
      const content = <div data-testid="dialog">{renderContent}</div>;
      return mockSheet.current ? (
        <DialogSheetPresentationContext.Provider value={mockSheetLayout}>
          {content}
        </DialogSheetPresentationContext.Provider>
      ) : (
        content
      );
    },
  };
});

jest.mock('../../primitives', () => {
  const View = ({
    children,
    testID,
    width,
    flex,
  }: {
    children?: ReactNode;
    testID?: string;
    width?: number | string;
    flex?: number;
  }) => (
    <div data-testid={testID} data-width={width} data-flex={flex}>
      {children}
    </div>
  );
  return { Stack: View, XStack: View, YStack: View };
});

const FIRST_SWATCH = `picker-palette-${DEFAULT_COLOR_PICKER_COLORS[0]}`;

function renderOpenPicker() {
  return render(<ColorPicker testID="picker" open />);
}

describe('ColorPicker dialog palette', () => {
  afterEach(() => {
    mockMedia.current = { md: true };
    mockWindow.current = { width: 390, height: 844 };
    mockSheet.current = true;
  });

  it('fills the sheet width in a portrait window', () => {
    renderOpenPicker();
    expect(screen.getByTestId('picker-palette').dataset.width).toBe('100%');
    const swatch = screen.getByTestId(FIRST_SWATCH);
    expect(swatch.dataset.flex).toBe('1');
    expect(swatch.dataset.width).toBeUndefined();
  });

  // Native media stays `md` on a phone in landscape. A window under 768 pt
  // wide still gets a sheet there, as short as the window.
  it('keeps fixed-size swatches in a sheet on a landscape window', () => {
    mockWindow.current = { width: 667, height: 375 };
    renderOpenPicker();
    expect(screen.getByTestId('picker-palette').dataset.width).toBeUndefined();
    const swatch = screen.getByTestId(FIRST_SWATCH);
    expect(swatch.dataset.flex).toBeUndefined();
    expect(swatch.dataset.width).toBe('28');
  });

  // Native media is clamped to phone widths on an iPad too, so it reports
  // `md` in portrait, where the dialog is a centered card sized by its
  // content: a palette that took its width from it would collapse.
  it.each([
    ['an iPad in portrait', { width: 834, height: 1194 }],
    ['a phone in landscape', { width: 874, height: 402 }],
  ])('keeps fixed-size swatches in a centered dialog on %s', (_, size) => {
    mockWindow.current = size;
    mockSheet.current = false;
    renderOpenPicker();
    expect(screen.getByTestId('picker-palette').dataset.width).toBeUndefined();
    const swatch = screen.getByTestId(FIRST_SWATCH);
    expect(swatch.dataset.flex).toBeUndefined();
    expect(swatch.dataset.width).toBe('28');
  });

  it('keeps a requested swatch size in a portrait window', () => {
    render(<ColorPicker testID="picker" open swatchSize={44} />);
    expect(screen.getByTestId(FIRST_SWATCH).dataset.width).toBe('44');
  });

  it('offers every default color', () => {
    renderOpenPicker();
    expect(
      DEFAULT_COLOR_PICKER_COLORS.filter((color) =>
        screen.queryByTestId(`picker-palette-${color}`),
      ),
    ).toHaveLength(DEFAULT_COLOR_PICKER_COLORS.length);
  });
});
