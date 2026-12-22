/** @jest-environment jsdom */

import { useMemo, useRef } from 'react';
import type { ReactNode } from 'react';

import { render, screen } from '@testing-library/react';

import platformEnv from '@onekeyhq/shared/src/platformEnv';

import { PageContext } from './PageContext';
import { BasicPageFooter, PageFooter } from './PageFooter';

import type { IPageFooterRef } from './PageContext';
import type { IPageFooterProps } from './type';

// The library reports the height as a negative offset
const mockKeyboard = { height: 0, progress: 0 };
const mockAccessoryHeight = 40;
const mockSafeBottom = 34;
let mockGtMd = false;

jest.mock('react-native-reanimated', () => {
  const React = jest.requireActual<typeof import('react')>('react');
  // Runs the worklets on render, so a rerender reads the shared values as
  // they are by then
  const View = ({
    children,
    style,
    pointerEvents,
    onLayout,
  }: {
    children?: ReactNode;
    style?: unknown;
    pointerEvents?: string;
    onLayout?: (event: unknown) => void;
  }) => {
    React.useLayoutEffect(() => {
      onLayout?.({ nativeEvent: { layout: { height: mockAccessoryHeight } } });
    });
    let testID = 'footer-zone';
    if (onLayout) testID = 'accessory-zone';
    else if (pointerEvents === 'none') testID = 'keyboard-backdrop';
    return (
      <div
        data-testid={testID}
        data-style={JSON.stringify(
          Object.assign({}, ...[style].flat().filter(Boolean)),
        )}
      >
        {children}
      </div>
    );
  };
  return {
    __esModule: true,
    default: { View },
    useAnimatedStyle: (updater: () => object) => updater(),
    useDerivedValue: (updater: () => unknown) => ({ value: updater() }),
    useSharedValue: (initial: unknown) =>
      React.useRef({ value: initial }).current,
  };
});
jest.mock('@onekeyhq/components/src/hooks/useStyle', () => ({
  useMedia: () => ({ gtMd: mockGtMd }),
}));
jest.mock('@onekeyhq/shared/src/platformEnv', () => ({
  __esModule: true,
  default: { isNative: true },
}));
jest.mock('../../hooks/useKeyboardController', () => ({
  useReanimatedKeyboardAnimation: () => ({
    height: { value: mockKeyboard.height },
    progress: { value: mockKeyboard.progress },
  }),
}));
jest.mock('../../optimization', () => ({ OptimizationView: () => null }));
jest.mock('../../primitives/Stack', () => ({
  Stack: ({ bg }: { bg?: string }) => <i data-bg={bg} />,
}));
jest.mock('./hooks', () => ({
  usePageFooterSafeAreaBottom: () => mockSafeBottom,
  usePageFooterTabBarHeight: () => 0,
  useSafeAreaBottom: () => mockSafeBottom,
}));
jest.mock('./PageFooterActions', () => ({
  FooterActions: () => <button type="button">Confirm</button>,
}));

const onKeyboardLiftChange = jest.fn();

function TestPage(props: IPageFooterProps) {
  const footerRef = useRef<IPageFooterRef>({});
  const context = useMemo(() => ({ footerRef }), []);
  return (
    <PageContext.Provider value={context}>
      <PageFooter {...props} />
      <BasicPageFooter onKeyboardLiftChange={onKeyboardLiftChange} />
    </PageContext.Provider>
  );
}

const content = <button type="button">Supply</button>;
const percentages = <div>percentages</div>;
const styleOf = (testID: string) =>
  JSON.parse(screen.getByTestId(testID).dataset.style ?? '{}') as Record<
    string,
    unknown
  >;
// Rendered again, the zone reads the accessory's measured height
const renderFooter = (props: IPageFooterProps) => {
  const view = render(<TestPage {...props} />);
  view.rerender(<TestPage {...props} />);
  return view;
};

beforeEach(() => {
  Object.assign(mockKeyboard, { height: 0, progress: 0 });
  mockGtMd = false;
  platformEnv.isNative = true;
  platformEnv.isNativeIOS = false;
  onKeyboardLiftChange.mockClear();
});

// OK-70031
describe('a footer the keyboard covers', () => {
  const openKeyboard = () =>
    Object.assign(mockKeyboard, { height: -300, progress: 1 });

  it('leaves its content at the bottom of the page, the zone growing to the keyboard', () => {
    const closed = renderFooter({ coveredByKeyboard: true, children: content });
    expect(styleOf('footer-zone')).toEqual({
      justifyContent: 'flex-end',
      paddingBottom: mockSafeBottom,
      minHeight: 0,
    });
    closed.unmount();

    openKeyboard();
    renderFooter({ coveredByKeyboard: true, children: content });
    expect(styleOf('footer-zone')).toEqual({
      // Under the content nothing changes, so it's where it was
      justifyContent: 'flex-end',
      paddingBottom: mockSafeBottom,
      minHeight: 300,
    });
    // The page ends at the keyboard's top: it cancels the library's inset
    expect(onKeyboardLiftChange).toHaveBeenLastCalledWith(true);
  });

  it('keeps the accessory on the keyboard, and the page above it', () => {
    openKeyboard();
    renderFooter({
      coveredByKeyboard: true,
      keyboardAccessory: percentages,
      children: content,
    });
    expect(styleOf('accessory-zone')).toEqual({
      position: 'absolute',
      left: 0,
      right: 0,
      bottom: 300,
      opacity: 1,
      pointerEvents: 'box-none',
    });
    expect(styleOf('footer-zone').minHeight).toBe(300 + mockAccessoryHeight);
  });

  // The keyboard of iOS 26 is see-through: a black button showed as a dark bar
  // behind its keys
  it('shows none of its content through the iOS keyboard', () => {
    platformEnv.isNativeIOS = true;
    const closed = renderFooter({ coveredByKeyboard: true, children: content });
    expect(styleOf('keyboard-backdrop').height).toBe(0);
    closed.unmount();

    openKeyboard();
    renderFooter({
      coveredByKeyboard: true,
      keyboardAccessory: percentages,
      children: content,
    });
    const backdrop = screen.getByTestId('keyboard-backdrop');
    expect(styleOf('keyboard-backdrop')).toEqual({
      position: 'absolute',
      left: 0,
      right: 0,
      bottom: 0,
      height: 300,
    });
    expect(backdrop.querySelector('[data-bg="$bgApp"]')).not.toBeNull();
    // Drawn over the content and under the accessory
    expect(backdrop.previousSibling?.textContent).toBe('Supply');
    expect(backdrop.nextSibling).toBe(screen.getByTestId('accessory-zone'));
  });

  it('puts nothing behind the Android keyboard, which is opaque', () => {
    openKeyboard();
    renderFooter({ coveredByKeyboard: true, children: content });
    expect(screen.queryByTestId('keyboard-backdrop')).toBeNull();
  });

  it('shows no accessory over the footer once the keyboard is gone, nor lets it take a press', () => {
    renderFooter({
      coveredByKeyboard: true,
      keyboardAccessory: percentages,
      children: content,
    });
    expect(styleOf('accessory-zone')).toMatchObject({
      position: 'absolute',
      opacity: 0,
      pointerEvents: 'none',
    });
    expect(styleOf('footer-zone').minHeight).toBe(0);
  });

  // Android's floating keyboard is shown, and covers nothing of the page
  it('gives the accessory its own place under the content while the keyboard takes no height', () => {
    Object.assign(mockKeyboard, { height: -0, progress: 1 });
    renderFooter({
      coveredByKeyboard: true,
      keyboardAccessory: percentages,
      children: content,
    });
    expect(styleOf('accessory-zone')).toMatchObject({
      position: 'relative',
      bottom: 0,
      opacity: 1,
      pointerEvents: 'box-none',
    });
    expect(styleOf('footer-zone')).toMatchObject({
      paddingBottom: mockSafeBottom,
      minHeight: 0,
    });
    expect(screen.getByTestId('footer-zone').textContent).toBe(
      'Supplypercentages',
    );
  });

  it('keeps the padding of the default actions', () => {
    openKeyboard();
    renderFooter({ coveredByKeyboard: true, onConfirmText: 'Confirm' });
    expect(styleOf('footer-zone').paddingBottom).toBe(mockSafeBottom - 10);
  });

  it('stands still on a wide screen, the accessory under its content', () => {
    mockGtMd = true;
    openKeyboard();
    renderFooter({
      coveredByKeyboard: true,
      keyboardAccessory: percentages,
      children: content,
    });
    expect(styleOf('footer-zone')).toMatchObject({
      paddingBottom: mockSafeBottom,
      minHeight: 0,
    });
    expect(styleOf('accessory-zone')).toMatchObject({
      position: 'relative',
      bottom: 0,
      opacity: 1,
      pointerEvents: 'box-none',
    });
    expect(onKeyboardLiftChange).toHaveBeenLastCalledWith(false);
  });

  it('is an ordinary footer off native', () => {
    platformEnv.isNative = false;
    const view = renderFooter({
      coveredByKeyboard: true,
      keyboardAccessory: percentages,
      children: content,
    });
    expect(view.queryByTestId('accessory-zone')).toBeNull();
    expect(screen.getByTestId('footer-zone').textContent).toBe(
      'Supplypercentages',
    );
  });

  it('leaves the other footers riding the keyboard', () => {
    openKeyboard();
    renderFooter({ children: content });
    expect(styleOf('footer-zone')).toEqual({ paddingBottom: 300 });
    expect(onKeyboardLiftChange).toHaveBeenLastCalledWith(true);
  });
});
