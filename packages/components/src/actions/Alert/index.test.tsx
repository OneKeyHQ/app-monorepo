/**
 * @jest-environment jsdom
 * @jest-environment-options {"customExportConditions": ["node", "node-addons"]}
 */
// oxlint-disable react-perf/jsx-no-new-function-as-prop, react-perf/jsx-no-new-object-as-prop -- test props capture each case's state
import type { ReactNode, Ref } from 'react';
import { createRef } from 'react';

import { Alert, AlertGroup } from '.';

import { fireEvent, render, screen } from '@testing-library/react';

import type { IAlertProps, IAlertType } from '.';
import type { TamaguiElement } from '../../shared/tamagui';

type IMockBoxProps = {
  children?: ReactNode;
  testID?: string;
  ref?: Ref<HTMLDivElement>;
};

type IMockButtonProps = IMockBoxProps & {
  variant?: string;
  disabled?: boolean;
  loading?: boolean;
  onPress?: () => void;
  'aria-label'?: string;
};

jest.mock('react-native', () => ({
  Platform: { OS: 'web' },
  StyleSheet: { hairlineWidth: 1 },
}));
jest.mock('react-intl', () => ({
  useIntl: () => ({ formatMessage: ({ id }: { id: string }) => id }),
}));
jest.mock('@onekeyhq/shared/src/locale', () => ({
  ETranslations: { explore_dismiss: 'explore.dismiss' },
}));
jest.mock('@onekeyhq/shared/src/platformEnv', () => ({
  __esModule: true,
  default: { isNative: false },
}));
jest.mock('@onekeyhq/components/src/shared/tamagui', () => ({
  styled: (component: unknown) => component,
}));
jest.mock('../../primitives', () => {
  const Box = ({ children, testID, ref }: IMockBoxProps) => (
    <div ref={ref} data-testid={testID}>
      {children}
    </div>
  );
  return {
    Stack: Box,
    XStack: Box,
    YStack: Box,
    SizableText: ({ children, color }: IMockBoxProps & { color?: string }) => (
      <span data-color={color}>{children}</span>
    ),
    Icon: ({ name, color }: { name: string; color: string }) => (
      <i data-testid={`icon-${name}`} data-color={color} />
    ),
    Button: ({
      children,
      testID,
      variant,
      disabled,
      loading,
      onPress,
    }: IMockButtonProps) => (
      <button
        type="button"
        data-testid={testID}
        data-variant={variant}
        data-loading={loading}
        disabled={disabled}
        onClick={onPress}
      >
        {children}
      </button>
    ),
  };
});
jest.mock('../IconButton', () => ({
  IconButton: ({
    testID,
    onPress,
    'aria-label': ariaLabel,
  }: IMockButtonProps) => (
    <button
      type="button"
      data-testid={testID}
      aria-label={ariaLabel}
      onClick={onPress}
    />
  ),
}));

const noop = () => {};
const CHEVRON = 'icon-ChevronRightSmallOutline';
const action = { primary: 'View', onPrimaryPress: noop };

function getTextColumn() {
  return screen.getByText('Title').parentElement as HTMLElement;
}

describe('Alert props', () => {
  it('do not let an alert say too little or draw itself', () => {
    const title = 'Title';
    const renderTitle = () => <b>Title</b>;
    // The type check is the assertion here: each line has to fail it.
    const misuses: IAlertProps[] = [
      // @ts-expect-error -- no type
      { title },
      // @ts-expect-error -- nothing to say
      { type: 'info' },
      // @ts-expect-error -- two headings
      { type: 'info', title, renderTitle },
      // @ts-expect-error -- a warning with an icon of its own
      { type: 'warning', icon: 'BellOutline', title },
      // @ts-expect-error -- an error with an icon of its own
      { type: 'critical', icon: 'BellOutline', title },
      // @ts-expect-error -- a type that is gone
      { type: 'danger', title },
      // @ts-expect-error -- an action that does nothing
      { type: 'info', title, action: { primary: 'View' } },
      // @ts-expect-error -- a button of its own
      { type: 'info', title, action: { ...action, primaryVariant: 'primary' } },
      // @ts-expect-error -- can be closed, but nobody remembers
      { type: 'info', title, closable: true },
      // @ts-expect-error -- a surface of its own
      { type: 'info', title, bg: '$bgApp' },
      // @ts-expect-error -- a padding of its own
      { type: 'info', title, px: '$2' },
      // @ts-expect-error -- a shape of its own
      { type: 'info', title, borderRadius: '$2' },
      // @ts-expect-error -- a button as a whole
      { type: 'info', title, onPress: noop },
    ];
    expect(misuses).toBeDefined();
  });
});

describe('Alert icon', () => {
  it.each<[IAlertType, string, string]>([
    ['critical', 'icon-ErrorSolid', '$iconCritical'],
    ['warning', 'icon-ErrorOutline', '$iconCaution'],
    ['info', 'icon-InfoCircleOutline', '$textInfo'],
    ['success', 'icon-CheckRadioOutline', '$iconSuccess'],
  ])('gives %s its own', (type, testID, color) => {
    render(<Alert type={type} title="Title" />);
    expect(screen.getByTestId(testID).dataset.color).toBe(color);
  });

  it('leaves the default type without one', () => {
    render(<Alert type="default" title="Title" />);
    expect(screen.queryByTestId(/^icon-/)).toBeNull();
  });

  it('keeps the color of the type for an icon of the caller', () => {
    render(<Alert type="info" icon="BellOutline" title="Title" />);
    expect(screen.getByTestId('icon-BellOutline').dataset.color).toBe(
      '$textInfo',
    );
    expect(screen.queryByTestId('icon-InfoCircleOutline')).toBeNull();
  });

  it('draws a type it does not know like the default one', () => {
    render(<Alert type={'danger' as IAlertType as 'info'} title="Title" />);
    expect(screen.getByText('Title')).toBeTruthy();
    expect(screen.queryByTestId(/^icon-/)).toBeNull();
  });
});

describe('Alert text', () => {
  it('only subdues a description that has a heading above it', () => {
    const { rerender } = render(<Alert type="info" description="Body" />);
    expect(screen.getByText('Body').dataset.color).toBe('$text');

    rerender(<Alert type="info" title="Title" description="Body" />);
    expect(screen.getByText('Body').dataset.color).toBe('$textSubdued');

    rerender(
      <Alert
        type="info"
        renderTitle={() => <b>Custom</b>}
        description="Body"
      />,
    );
    expect(screen.getByText('Body').dataset.color).toBe('$textSubdued');
  });

  it('forwards its ref', () => {
    const ref = createRef<TamaguiElement>();
    render(<Alert ref={ref} type="info" title="Title" testID="notice" />);
    expect(ref.current).toBe(screen.getByTestId('notice'));
  });
});

describe('Alert action', () => {
  it('is a button next to the text when the alert cannot be closed', () => {
    render(<Alert type="info" title="Title" action={action} />);
    const button = screen.getByTestId('alert-primary-btn');
    expect(button.dataset.variant).toBe('secondary');
    expect(getTextColumn().contains(button)).toBe(false);
    expect(screen.queryByTestId(CHEVRON)).toBeNull();
    expect(screen.queryByTestId('alert-close-btn')).toBeNull();
  });

  it('is a button under the text when it asks for that', () => {
    render(
      <Alert
        type="info"
        title="Title"
        action={action}
        actionLayout="vertical"
      />,
    );
    const button = screen.getByTestId('alert-primary-btn');
    expect(getTextColumn().contains(button)).toBe(true);
  });

  it('is a link when the alert can be closed', () => {
    render(<Alert type="info" title="Title" action={action} onClose={noop} />);
    const link = screen.getByTestId('alert-primary-btn');
    expect(link.dataset.variant).toBe('tertiary');
    expect(link.contains(screen.getByTestId(CHEVRON))).toBe(true);
    expect(getTextColumn().contains(link)).toBe(false);
  });

  it.each<[string, IAlertProps['action']]>([
    ['it asks for something', { ...action, kind: 'button' }],
    ['there are two', { ...action, secondary: 'Later' }],
  ])(
    'is a button under the text of an alert that can be closed when %s',
    (_, given) => {
      render(<Alert type="info" title="Title" action={given} onClose={noop} />);
      const button = screen.getByTestId('alert-primary-btn');
      expect(button.dataset.variant).toBe('secondary');
      expect(getTextColumn().contains(button)).toBe(true);
      expect(screen.queryByTestId(CHEVRON)).toBeNull();
    },
  );

  it('ignores the kind on an alert that cannot be closed', () => {
    render(
      <Alert type="info" title="Title" action={{ ...action, kind: 'link' }} />,
    );
    expect(screen.queryByTestId(CHEVRON)).toBeNull();
  });

  it('calls back and passes its states on', () => {
    const onPrimaryPress = jest.fn();
    const onSecondaryPress = jest.fn();
    render(
      <Alert
        type="info"
        title="Title"
        action={{
          primary: 'Retry',
          onPrimaryPress,
          isPrimaryLoading: true,
          secondary: 'Later',
          onSecondaryPress,
          isSecondaryDisabled: true,
          secondaryVariant: 'secondary',
        }}
      />,
    );
    const primary = screen.getByTestId('alert-primary-btn');
    const secondary = screen.getByTestId<HTMLButtonElement>(
      'alert-secondary-btn',
    );
    expect(primary.dataset.loading).toBe('true');
    expect(secondary.dataset.variant).toBe('secondary');
    expect(secondary.disabled).toBe(true);

    fireEvent.click(primary);
    fireEvent.click(secondary);
    expect(onPrimaryPress).toHaveBeenCalledTimes(1);
    expect(onSecondaryPress).not.toHaveBeenCalled();
  });

  it('leaves the second action quiet unless it weighs the same', () => {
    render(
      <Alert
        type="info"
        title="Title"
        action={{ ...action, secondary: 'Later' }}
      />,
    );
    expect(screen.getByTestId('alert-secondary-btn').dataset.variant).toBe(
      'tertiary',
    );
  });
});

describe('Alert close', () => {
  it('hides right away and tells the caller', () => {
    const onClose = jest.fn();
    render(<Alert type="info" title="Title" onClose={onClose} />);
    const close = screen.getByTestId('alert-close-btn');
    expect(close.getAttribute('aria-label')).toBe('explore.dismiss');

    fireEvent.click(close);
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(screen.queryByText('Title')).toBeNull();
  });
});

describe('Alert test ids', () => {
  it('derives the ones of its buttons from its own', () => {
    render(
      <Alert
        testID="notice"
        type="info"
        title="Title"
        action={{ ...action, secondary: 'Later' }}
        onClose={noop}
      />,
    );
    ['notice', 'notice-action', 'notice-secondary', 'notice-close'].forEach(
      (testID) => expect(screen.getByTestId(testID)).toBeTruthy(),
    );
  });

  it('prefers the ones the action brings', () => {
    render(
      <Alert
        testID="notice"
        type="info"
        title="Title"
        action={{
          ...action,
          primaryTestID: 'first',
          secondary: 'Later',
          secondaryTestID: 'second',
        }}
      />,
    );
    expect(screen.getByTestId('first')).toBeTruthy();
    expect(screen.getByTestId('second')).toBeTruthy();
  });
});

describe('AlertGroup', () => {
  it('renders nothing without alerts', () => {
    const { container } = render(
      <AlertGroup>
        {null}
        {false}
        {[null, undefined]}
      </AlertGroup>,
    );
    expect(container.childElementCount).toBe(0);
  });

  it('renders the alerts it has', () => {
    render(
      <AlertGroup testID="group">
        {null}
        <Alert type="info" title="Title" />
      </AlertGroup>,
    );
    expect(screen.getByTestId('group').textContent).toBe('Title');
  });
});
