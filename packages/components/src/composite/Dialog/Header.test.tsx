/** @jest-environment jsdom */
import type { ReactNode } from 'react';

import { render } from '@testing-library/react';

import { DialogHeader, DialogHeaderContext } from './Header';

import type { IDialogHeaderProps } from './type';

let mockLiquidGlass = false;

jest.mock('../../content/GlassView', () => ({
  isLiquidGlassAvailable: () => mockLiquidGlass,
}));

jest.mock('../../content/GlassButtonCapsule', () => ({
  GlassButtonCapsule: ({ children }: { children?: ReactNode }) => children,
}));

jest.mock('../../actions/IconButton', () => ({
  IconButton: () => null,
}));

jest.mock('../../content/RichSizeableText', () => ({
  RichSizeableText: () => null,
}));

jest.mock('../../hocs/Provider/hooks/useProviderValue', () => ({
  useSettingConfig: () => ({}),
}));

jest.mock('../../primitives', () => ({
  Heading: ({ children }: { children?: ReactNode }) => <h2>{children}</h2>,
  Icon: () => null,
  SizableText: ({ children }: { children?: ReactNode }) => <p>{children}</p>,
  Stack: ({
    children,
    minHeight,
    justifyContent,
  }: {
    children?: ReactNode;
    minHeight?: number;
    justifyContent?: string;
  }) => (
    <div data-min-height={minHeight} data-justify-content={justifyContent}>
      {children}
    </div>
  ),
}));

const headerContext = {
  headerProps: {} as IDialogHeaderProps,
  setHeaderProps: jest.fn(),
};
const onClose = jest.fn();

function renderHeader(
  headerProps: IDialogHeaderProps,
  { hideCloseButton = false }: { hideCloseButton?: boolean } = {},
) {
  headerContext.headerProps = headerProps;
  return render(
    <DialogHeaderContext.Provider value={headerContext}>
      <DialogHeader onClose={onClose} hideCloseButton={hideCloseButton} />
    </DialogHeaderContext.Provider>,
  );
}

// The minHeight wrapper around the title, if any.
function titleRowMinHeight(container: HTMLElement) {
  return container
    .querySelector('h2')
    ?.parentElement?.getAttribute('data-min-height');
}

function titleRowJustify(container: HTMLElement) {
  return container
    .querySelector('h2')
    ?.parentElement?.getAttribute('data-justify-content');
}

describe('DialogHeader title row', () => {
  afterEach(() => {
    mockLiquidGlass = false;
  });

  it('takes the glass close button height so the description clears it', () => {
    mockLiquidGlass = true;
    const { container } = renderHeader({
      title: 'Remove wallet',
      description: 'Write down the recovery phrase first.',
    });
    expect(titleRowMinHeight(container)).toBe('38');
    // Centered on the button.
    expect(titleRowJustify(container)).toBe('center');
  });

  // A bounded dialog draws the same close button outside the header.
  it('also clears the close button of a bounded dialog', () => {
    mockLiquidGlass = true;
    const { container } = renderHeader(
      { title: 'Remove wallet', description: 'Write it down first.' },
      { hideCloseButton: true },
    );
    expect(titleRowMinHeight(container)).toBe('38');
  });

  it('keeps the plain title without the glass button', () => {
    const { container } = renderHeader({
      title: 'Remove wallet',
      description: 'Write down the recovery phrase first.',
    });
    expect(titleRowMinHeight(container)).toBeNull();
  });

  it('keeps the plain title when there is no close button', () => {
    mockLiquidGlass = true;
    const { container } = renderHeader({
      title: 'Remove wallet',
      showExitButton: false,
    });
    expect(titleRowMinHeight(container)).toBeNull();
  });

  it('keeps the plain title under an icon, where the button sits beside the icon', () => {
    mockLiquidGlass = true;
    const { container } = renderHeader({
      title: 'Remove wallet',
      icon: 'DeleteOutline',
    });
    expect(titleRowMinHeight(container)).toBeNull();
  });

  it('keeps the plain title under a custom icon', () => {
    mockLiquidGlass = true;
    const { container } = renderHeader({
      title: 'Remove wallet',
      renderIcon: <span />,
    });
    expect(titleRowMinHeight(container)).toBeNull();
  });
});
