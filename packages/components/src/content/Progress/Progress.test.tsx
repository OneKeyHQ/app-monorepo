/** @jest-environment jsdom */

import type {
  ForwardRefRenderFunction,
  ForwardedRef,
  PropsWithoutRef,
  ReactNode,
} from 'react';

import { Progress } from '.';

import { act, render, screen } from '@testing-library/react';

import { OneKeyLocalError } from '@onekeyhq/shared/src/errors';
import platformEnv from '@onekeyhq/shared/src/platformEnv';

import {
  Progress as ImmediateProgress,
  getProgressIndicatorTranslateX,
} from './Progress';

import type { LayoutChangeEvent } from 'react-native';

interface IRecordedHostProps {
  children?: ReactNode;
  role?: string;
  width?: number | string;
  x?: number;
  opacity?: number;
  left?: number | string;
  ml?: number;
  transition?: string | null;
  transform?: Array<{ translateX?: string | number }>;
  onLayout?: (event: LayoutChangeEvent) => void;
  'aria-valuemin'?: number;
  'aria-valuemax'?: number;
  'aria-valuenow'?: number;
  'aria-valuetext'?: string;
  'data-state'?: string;
  'data-value'?: number;
  'data-max'?: number;
}

const recordedFrames: IRecordedHostProps[] = [];

jest.mock('@onekeyhq/components/src/shared/tamagui', () => {
  const React = jest.requireActual<typeof import('react')>('react');

  const Host = React.forwardRef(function MockTamaguiHost(
    props: IRecordedHostProps,
    ref: ForwardedRef<HTMLDivElement>,
  ) {
    recordedFrames.push(props);
    const translateX = props.transform?.[0]?.translateX;
    return (
      <div
        ref={ref}
        role={props.role}
        aria-valuemin={props['aria-valuemin']}
        aria-valuemax={props['aria-valuemax']}
        aria-valuenow={props['aria-valuenow']}
        aria-valuetext={props['aria-valuetext']}
        data-state={props['data-state']}
        data-width={props.width === undefined ? undefined : String(props.width)}
        data-translate-x={
          translateX === undefined ? undefined : String(translateX)
        }
        data-x={props.x === undefined ? undefined : String(props.x)}
        data-opacity={
          props.opacity === undefined ? undefined : String(props.opacity)
        }
        data-transition={
          props.transition === undefined ? undefined : String(props.transition)
        }
        data-has-onlayout={String(typeof props.onLayout === 'function')}
      >
        {props.children}
      </div>
    );
  });

  function createContextScope() {
    function createScopedContext<T>(rootName: string) {
      const Ctx = React.createContext<T | null>(null);
      function Provider({
        children,
        scope: _scope,
        ...value
      }: T & { children?: ReactNode; scope?: unknown }) {
        return React.createElement(
          Ctx.Provider,
          { value: value as T },
          children,
        );
      }
      function useScopedContext(consumerName: string) {
        const ctx = React.useContext(Ctx);
        if (!ctx) {
          throw new OneKeyLocalError(
            `${consumerName} must be used within ${rootName}`,
          );
        }
        return ctx;
      }
      return [Provider, useScopedContext] as const;
    }
    return [createScopedContext, () => () => ({})] as const;
  }

  return {
    ThemeableStack: Host,
    styled: (Component: typeof Host) =>
      Object.assign(Component, {
        styleable: <P extends object>(
          renderFn: ForwardRefRenderFunction<
            HTMLDivElement,
            PropsWithoutRef<P>
          >,
        ) => React.forwardRef<HTMLDivElement, P>(renderFn),
      }),
    withStaticProperties: <T extends object, S extends object>(
      component: T,
      statics: S,
    ) => Object.assign(component, statics),
    createContextScope,
    getSize: (val: unknown) => val,
    getVariableValue: (val: unknown) => (typeof val === 'number' ? val : 16),
  };
});

jest.mock('../../primitives/View', () => {
  const React = jest.requireActual<typeof import('react')>('react');
  return {
    View: ({ left, ml }: { left?: number | string; ml?: number }) =>
      React.createElement('div', {
        'data-testid': 'progress-gap',
        'data-left': left === undefined ? undefined : String(left),
        'data-ml': ml === undefined ? undefined : String(ml),
      }),
  };
});

describe('Progress', () => {
  beforeEach(() => {
    recordedFrames.length = 0;
    (platformEnv as { isNative: boolean; isNativeAndroid: boolean }).isNative =
      false;
    (
      platformEnv as { isNative: boolean; isNativeAndroid: boolean }
    ).isNativeAndroid = false;
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  describe('getProgressIndicatorTranslateX', () => {
    it('computes exact unscaled percentage offsets across valid and boundary inputs', () => {
      expect(getProgressIndicatorTranslateX(0, 100)).toBe('-100%');
      expect(getProgressIndicatorTranslateX(33, 100)).toBe('-67%');
      expect(getProgressIndicatorTranslateX(100, 100)).toBe('0%');
      expect(getProgressIndicatorTranslateX(null, 100)).toBe('-100%');
      expect(getProgressIndicatorTranslateX(1, 3)).toBe('-66.6667%');
      expect(getProgressIndicatorTranslateX(100, 200)).toBe('-50%');
      expect(getProgressIndicatorTranslateX(-10, 100)).toBe('-100%');
      expect(getProgressIndicatorTranslateX(150, 100)).toBe('0%');
      expect(getProgressIndicatorTranslateX(Number.NaN, 100)).toBe('-100%');
      expect(getProgressIndicatorTranslateX(50, Number.POSITIVE_INFINITY)).toBe(
        '-50%',
      );
      expect(getProgressIndicatorTranslateX(100 - 1e-7, 100)).toBe('0%');
    });
  });

  it('renders percentage transform immediately on Web without attaching onLayout measurement', () => {
    render(<Progress value={33} size="small" animated={false} />);

    const bar = screen.getByRole('progressbar');
    expect(bar.getAttribute('aria-valuenow')).toBe('33');
    expect(bar.getAttribute('data-has-onlayout')).toBe('false');

    const indicator = bar.firstElementChild as HTMLElement;
    expect(indicator).toBeTruthy();
    expect(indicator.getAttribute('data-width')).toBe('100%');
    expect(indicator.getAttribute('data-translate-x')).toBe('-67%');
    expect(indicator.getAttribute('data-transition')).toBe('null');
  });

  it('forwards explicit caller onLayout and renders percentage gap on Web without layout measurement', () => {
    const onLayout = jest.fn();
    render(
      <Progress
        value={25}
        size="small"
        animated={false}
        gap={4}
        onLayout={onLayout}
      />,
    );

    const bar = screen.getByRole('progressbar');
    expect(bar.getAttribute('data-has-onlayout')).toBe('true');
    const gapEl = screen.getByTestId('progress-gap');
    expect(gapEl.getAttribute('data-left')).toBe('25%');
    expect(gapEl.getAttribute('data-ml')).toBe('-2');
  });

  it('preserves lazy mount and CSS transform transition when animated on Web', () => {
    jest.useFakeTimers();
    render(<Progress value={40} size="small" animated />);

    const bar = screen.getByRole('progressbar');
    expect(bar.firstElementChild).toBeNull();

    act(() => {
      jest.advanceTimersByTime(300);
    });
    const indicator = bar.firstElementChild as HTMLElement;
    expect(indicator).toBeTruthy();
    expect(indicator.getAttribute('data-translate-x')).toBe('-100%');
    expect(indicator.getAttribute('data-transition')).toBe('quick');

    act(() => {
      jest.advanceTimersByTime(300);
    });
    expect(bar.getAttribute('aria-valuenow')).toBe('40');
    expect(indicator.getAttribute('data-translate-x')).toBe('-60%');
  });

  it('supports custom max values in ImmediateProgress on Web', () => {
    render(
      <ImmediateProgress value={50} max={200}>
        <ImmediateProgress.Indicator />
      </ImmediateProgress>,
    );

    const bar = screen.getByRole('progressbar');
    const indicator = bar.firstElementChild as HTMLElement;
    expect(bar.getAttribute('aria-valuemax')).toBe('200');
    expect(bar.getAttribute('aria-valuenow')).toBe('50');
    expect(indicator.getAttribute('data-translate-x')).toBe('-75%');
  });

  it('preserves Yoga onLayout pixel width and x offset on Native', () => {
    (platformEnv as { isNative: boolean }).isNative = true;
    render(
      <ImmediateProgress value={25} max={100}>
        <ImmediateProgress.Indicator transition="quick" />
      </ImmediateProgress>,
    );

    const bar = screen.getByRole('progressbar');
    expect(bar.getAttribute('data-has-onlayout')).toBe('true');
    const indicator = bar.firstElementChild as HTMLElement;
    expect(indicator.getAttribute('data-width')).toBe('0');
    expect(indicator.getAttribute('data-opacity')).toBe('0');
    expect(indicator.getAttribute('data-transition')).toBe('null');

    const rootFrame = recordedFrames.find((p) => p.role === 'progressbar');
    act(() => {
      rootFrame?.onLayout?.({
        nativeEvent: { layout: { x: 0, y: 0, width: 240, height: 2 } },
      } as LayoutChangeEvent);
    });

    expect(indicator.getAttribute('data-width')).toBe('240');
    expect(indicator.getAttribute('data-x')).toBe('-180');
    expect(indicator.getAttribute('data-opacity')).toBe('1');
    expect(indicator.getAttribute('data-transition')).toBe('quick');
  });
});
