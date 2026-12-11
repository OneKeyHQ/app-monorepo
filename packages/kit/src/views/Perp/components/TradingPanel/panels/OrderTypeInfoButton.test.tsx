/** @jest-environment jsdom */
/* cspell:ignore hoverable */
import type { ReactElement, ReactNode } from 'react';

import { act, fireEvent, render } from '@testing-library/react';

import { ETranslations } from '@onekeyhq/shared/src/locale';

import { PerpTestIDs } from '../../../testIDs';

import { OrderTypeInfoButton } from './OrderTypeInfoButton';

const mockOpenUrlExternal = jest.fn<void, [string]>();

type IMockPopoverProps = {
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
  hoverable?: unknown;
  offset?: number;
  floatingPanelProps?: Record<string, unknown>;
  renderTrigger: ReactElement<{ onPress?: () => unknown }>;
  renderContent: ReactNode;
};

let latestPopoverProps: IMockPopoverProps | undefined;

jest.mock('react-intl', () => ({
  useIntl: () => ({
    formatMessage: ({ id }: { id: string }) => id,
  }),
}));

jest.mock('@onekeyhq/shared/src/utils/openUrlUtils', () => ({
  openUrlExternal: (url: string) => {
    mockOpenUrlExternal(url);
  },
}));

jest.mock('@onekeyhq/components', () => {
  const React = jest.requireActual<typeof import('react')>('react');
  return {
    IconButton: ({
      testID,
      onPress,
    }: {
      testID?: string;
      onPress?: () => unknown;
    }) =>
      React.createElement('button', {
        'data-testid': testID,
        type: 'button',
        onClick: () => {
          onPress?.();
        },
      }),
    Popover: (props: IMockPopoverProps) => {
      latestPopoverProps = props;
      const triggerOnPress = props.renderTrigger.props.onPress;
      const composedPress = () => {
        const result = triggerOnPress?.();
        if (result !== false) {
          props.onOpenChange?.(!props.open);
        }
      };
      return React.createElement(
        'div',
        { 'data-testid': 'mock-popover' },
        React.cloneElement(props.renderTrigger, { onPress: composedPress }),
        props.open ? props.renderContent : null,
      );
    },
    SizableText: ({
      children,
      onPress,
    }: {
      children?: ReactNode;
      onPress?: () => void;
    }) => React.createElement('span', { onClick: onPress }, children),
    YStack: ({ children }: { children?: ReactNode }) =>
      React.createElement('div', null, children),
  };
});

describe('OrderTypeInfoButton', () => {
  beforeEach(() => {
    latestPopoverProps = undefined;
    mockOpenUrlExternal.mockReset();
  });

  it('opens in press mode on click and closes on dismiss on desktop', () => {
    const { getByTestId, getByText, queryByText } = render(
      <OrderTypeInfoButton
        description="Market order description"
        helpUrl="https://help.onekey.so/articles/15442238"
        isMobile={false}
      />,
    );

    expect(latestPopoverProps?.open).toBe(false);
    expect(latestPopoverProps?.hoverable).toEqual({
      delay: { open: 250, close: 300 },
    });
    expect(latestPopoverProps?.floatingPanelProps).toEqual({
      w: 280,
      borderRadius: '$2',
    });
    expect(latestPopoverProps?.offset).toBe(6);
    expect(queryByText(/Market order description/)).toBeNull();

    fireEvent.click(getByTestId(PerpTestIDs.OrderTypeInfoButton));

    expect(latestPopoverProps?.open).toBe(true);
    expect(latestPopoverProps?.hoverable).toBe(false);
    expect(getByText(/Market order description/)).toBeTruthy();

    act(() => {
      latestPopoverProps?.onOpenChange?.(false);
    });

    expect(latestPopoverProps?.open).toBe(false);
    expect(latestPopoverProps?.hoverable).toEqual({
      delay: { open: 250, close: 300 },
    });
  });

  it('keeps hover preview open and promotes to press mode when clicked', () => {
    const { getByTestId } = render(
      <OrderTypeInfoButton
        description="Limit order description"
        helpUrl="https://help.onekey.so/articles/15442238"
        isMobile={false}
      />,
    );

    // Hover opens the popover while staying hoverable.
    act(() => {
      latestPopoverProps?.onOpenChange?.(true);
    });
    expect(latestPopoverProps?.open).toBe(true);
    expect(latestPopoverProps?.hoverable).toEqual({
      delay: { open: 250, close: 300 },
    });

    // Clicking while hover-open pins it open instead of closing it.
    fireEvent.click(getByTestId(PerpTestIDs.OrderTypeInfoButton));
    expect(latestPopoverProps?.open).toBe(true);
    expect(latestPopoverProps?.hoverable).toBe(false);

    // Clicking again in press mode toggles it closed.
    fireEvent.click(getByTestId(PerpTestIDs.OrderTypeInfoButton));
    expect(latestPopoverProps?.open).toBe(false);
    expect(latestPopoverProps?.hoverable).toEqual({
      delay: { open: 250, close: 300 },
    });
  });

  it('opens the help url and closes when pressing learn more', () => {
    const { getByTestId, getByText } = render(
      <OrderTypeInfoButton
        description="Trigger order description"
        helpUrl="https://help.onekey.so/articles/15442238"
        isMobile={false}
      />,
    );

    fireEvent.click(getByTestId(PerpTestIDs.OrderTypeInfoButton));
    fireEvent.click(getByText(ETranslations.global_learn_more));

    expect(mockOpenUrlExternal).toHaveBeenCalledWith(
      'https://help.onekey.so/articles/15442238',
    );
    expect(latestPopoverProps?.open).toBe(false);
  });

  it('disables hover and uses mobile panel sizing when isMobile is true', () => {
    const { getByTestId } = render(
      <OrderTypeInfoButton
        description="Mobile order description"
        helpUrl="https://help.onekey.so/articles/15442238"
        isMobile
      />,
    );

    expect(latestPopoverProps?.hoverable).toBe(false);
    expect(latestPopoverProps?.offset).toBeUndefined();
    expect(latestPopoverProps?.floatingPanelProps).toEqual({ w: 360 });

    fireEvent.click(getByTestId(PerpTestIDs.OrderTypeInfoButton));
    expect(latestPopoverProps?.open).toBe(true);
  });
});
