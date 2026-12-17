/** @jest-environment jsdom */

import type { ReactNode } from 'react';

import { act, fireEvent, render, screen } from '@testing-library/react';

import { ETranslations } from '@onekeyhq/shared/src/locale';

import { SignatureConfirmCopyValue } from './SignatureConfirmCopyValue';

const mockCopyText = jest.fn<void, [string]>();

jest.mock('react-intl', () => ({
  useIntl: () => ({ formatMessage: ({ id }: { id: string }) => id }),
}));
jest.mock('@onekeyhq/shared/src/platformEnv', () => ({
  __esModule: true,
  default: {},
}));
jest.mock('@onekeyhq/components', () => {
  const Box = ({
    role,
    'aria-label': label,
    onPressIn,
    onPress,
    onKeyDown,
    onHoverIn,
    onHoverOut,
    children,
  }: {
    role?: string;
    'aria-label'?: string;
    onPressIn?: () => void;
    onPress?: (event: unknown) => void;
    onKeyDown?: () => void;
    onHoverIn?: () => void;
    onHoverOut?: () => void;
    children?: ReactNode;
  }) => (
    // oxlint-disable-next-line jsx-a11y/no-static-element-interactions -- The role comes from the press props.
    <div
      role={role}
      aria-label={label}
      onMouseDown={onPressIn}
      onClick={onPress}
      onKeyDown={onKeyDown}
      onMouseEnter={onHoverIn}
      onMouseLeave={onHoverOut}
    >
      {children}
    </div>
  );
  return {
    Icon: () => null,
    Tooltip: ({
      open,
      renderTrigger,
      renderContent,
    }: {
      open?: boolean;
      renderTrigger: ReactNode;
      renderContent: ReactNode;
    }) => (
      <>
        {renderTrigger}
        {open ? <div role="tooltip">{renderContent}</div> : null}
      </>
    ),
    XStack: Box,
    YStack: Box,
    preloadLazyTooltip: () => Promise.resolve(),
    useClipboard: () => ({ copyText: mockCopyText }),
  };
});
jest.mock('./SignatureConfirmRow', () => ({
  // As on the page, a key's press comes with no event.
  getSignatureConfirmPressProps: (onPress: () => void) => ({
    role: 'button',
    onPress,
    onKeyDown: () => onPress(),
  }),
  useSignatureConfirmValueAlign: () => ({ items: 'flex-end', text: 'right' }),
}));

const ADDRESS = '0x1111111111111111111111111111111111111111';
const COPY = `Copy address: ${ADDRESS}`;
const OPEN = `${ETranslations.global_view_in_blockchain_explorer}: To`;

function show(onOpenExplorer?: () => void) {
  render(
    <SignatureConfirmCopyValue
      label="To"
      text={ADDRESS}
      copyLabel="Copy address"
      onOpenExplorer={onOpenExplorer}
      note={<span>Known address</span>}
    >
      {ADDRESS}
    </SignatureConfirmCopyValue>,
  );
}

// What the mouse has selected.
let selected = '';
Object.defineProperty(globalThis, 'getSelection', {
  value: () => ({ toString: () => selected }),
});

describe('SignatureConfirmCopyValue', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    selected = '';
  });
  afterEach(() => {
    jest.useRealTimers();
  });

  it('copies the value when pressed, and opens the explorer only from its own mark', () => {
    const onOpenExplorer = jest.fn<void, []>();
    show(onOpenExplorer);
    fireEvent.click(screen.getByRole('button', { name: COPY }));
    expect(mockCopyText.mock.calls).toEqual([[ADDRESS]]);
    expect(onOpenExplorer).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: OPEN }));
    expect(onOpenExplorer).toHaveBeenCalledTimes(1);
    expect(mockCopyText).toHaveBeenCalledTimes(1);
  });

  it('opens the value large instead of copying it when it zooms', () => {
    const onZoom = jest.fn<void, [HTMLElement | null]>();
    render(
      <SignatureConfirmCopyValue
        label="To"
        text={ADDRESS}
        copyLabel="Copy address"
        onZoom={onZoom}
      >
        {ADDRESS}
      </SignatureConfirmCopyValue>,
    );
    fireEvent.click(screen.getByRole('button', { name: `To: ${ADDRESS}` }));
    expect(onZoom).toHaveBeenCalledTimes(1);
    expect(mockCopyText).not.toHaveBeenCalled();
  });

  it('has no explorer mark for what no explorer shows', () => {
    show();
    expect(screen.getAllByRole('button')).toHaveLength(1);
  });

  it('keeps what is under the value out of the press', () => {
    show();
    fireEvent.click(screen.getByText('Known address'));
    expect(mockCopyText).not.toHaveBeenCalled();
  });

  it('copies nothing when the mouse lets go of the part it just selected', () => {
    show();
    const value = screen.getByRole('button', { name: COPY });
    fireEvent.mouseDown(value);
    selected = ADDRESS.slice(0, 6);
    fireEvent.click(value);
    expect(mockCopyText).not.toHaveBeenCalled();
    // A press on what is already selected copies, and so does the keyboard.
    fireEvent.mouseDown(value);
    fireEvent.click(value);
    fireEvent.keyDown(value, { key: 'Enter' });
    expect(mockCopyText.mock.calls).toEqual([[ADDRESS], [ADDRESS]]);
  });

  it('says what pressing does once the pointer rests on it, until it is pressed or left', () => {
    jest.useFakeTimers();
    show(jest.fn<void, []>());
    const value = screen.getByRole('button', { name: COPY });
    const wait = (ms: number) => act(() => jest.advanceTimersByTime(ms));
    fireEvent.mouseEnter(value);
    wait(300);
    fireEvent.mouseLeave(value);
    wait(1000);
    expect(screen.queryByRole('tooltip')).toBeNull();

    fireEvent.mouseEnter(value);
    wait(1000);
    expect(screen.getByRole('tooltip').textContent).toBe('Copy address');
    fireEvent.click(value);
    expect(screen.queryByRole('tooltip')).toBeNull();
    wait(1000);
    expect(screen.queryByRole('tooltip')).toBeNull();
  });
});
